import { and, asc, desc, eq, isNotNull } from 'drizzle-orm';
import { type ReadLink, acceptanceStates, getDocument, readLinks } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { noPermission } from '../publications/errors';
import { INTRANET_VIEW } from '../publications/kinds';
import { type Subject, readerOf } from '../publications/visibility';
import { type Item, type Revision, MANAGE_LIBRARY, edits, foldersOf, itemWhere, libraryOpen, manages, missing, pathOf, seesItem } from './access';
import { publishedArticles } from './ports';
import { intranetLibraryItem, intranetLibraryRevision } from './schema';

export async function revisionOf(ctx: OperationContext, item: Item, id: Id | null) {
  if (!id) return null;
  const [row] = await ctx.tx.select().from(intranetLibraryRevision).where(and(
    eq(intranetLibraryRevision.organizationId, ctx.organization.id), eq(intranetLibraryRevision.itemId, item.id), eq(intranetLibraryRevision.id, id),
  ));
  return row ?? null;
}

export function variantOf(revision: Revision, locale?: string) {
  return revision.variants.find(variant => variant.locale === locale) ?? revision.variants[0]!;
}

function revisionView(revision: Revision) {
  return { id: revision.id, number: revision.number, variants: revision.variants, url: revision.url, documentVersionId: revision.documentVersionId, altText: revision.altText, changeNote: revision.changeNote, publishedAt: revision.publishedAt };
}

async function readablePolicy(ctx: OperationContext, revision: Revision) {
  if (!revision.policyDocumentId) return null;
  try {
    return (await getDocument(ctx, { id: revision.policyDocumentId })).current;
  }
  catch (error) {
    if (HuvelaError.is(error, 'not_found') || HuvelaError.is(error, 'no_access') || HuvelaError.is(error, 'no_permission')) return null;
    throw error;
  }
}

export async function itemView(ctx: OperationContext, reader: Subject, row: Item, editable: boolean, withLinks = false) {
  const current = await revisionOf(ctx, row, row.currentId);
  const draft = editable ? await revisionOf(ctx, row, row.draftId) : null;
  const history = editable
    ? await ctx.tx.select().from(intranetLibraryRevision).where(and(
        eq(intranetLibraryRevision.organizationId, ctx.organization.id), eq(intranetLibraryRevision.itemId, row.id), isNotNull(intranetLibraryRevision.publishedAt),
      )).orderBy(desc(intranetLibraryRevision.number)).limit(100)
    : [];
  const policy = withLinks && current ? await readablePolicy(ctx, current) : null;
  if (withLinks && current?.policyId && !policy && !editable) throw missing();
  const acceptance = policy && current?.policyId && reader.personId
    ? (await acceptanceStates(ctx, { policyId: current.policyId, personIds: [reader.personId] }))[reader.personId] ?? null
    : null;
  const ids = [...new Set([policy?.id, current?.documentVersionId, draft?.documentVersionId, ...history.map(version => version.documentVersionId)].filter((id): id is Id => Boolean(id)))].slice(0, 100);
  const downloads: Readonly<Record<Id, ReadLink>> = withLinks ? await readLinks(ctx, { documentVersionIds: ids }) : {};
  const display = withLinks && current?.altText && current.documentVersionId
    ? (await readLinks(ctx, { documentVersionIds: [current.documentVersionId], rendition: 'display', inline: true }))[current.documentVersionId] ?? null
    : null;
  return {
    id: row.id, kind: row.kind, folderId: row.folderId, version: row.version, state: row.state,
    ...(editable ? { stewardPersonId: row.stewardPersonId, stewardUnitId: row.stewardUnitId, reviewBy: row.reviewBy } : {}),
    editable, current: current ? revisionView(current) : null, draft: draft ? revisionView(draft) : null,
    history: history.map(revisionView), downloads, display, policy: policy ? { versionId: policy.id, number: policy.number, acceptance } : null,
  };
}

export const libraryItem = defineQuery('intranet.libraryItem', async (ctx, input: { id: Id }) => {
  const [row] = await ctx.tx.select().from(intranetLibraryItem).where(itemWhere(ctx, input.id));
  if (!row) throw missing();
  const reader = await readerOf(ctx);
  const editable = await edits(ctx, reader, row);
  if (!editable && !await seesItem(ctx, reader, row, await foldersOf(ctx))) throw missing();
  return itemView(ctx, reader, row, editable, true);
});

export async function visibleLibraryItems(ctx: OperationContext, input: { manage?: boolean } = {}) {
  const folders = await foldersOf(ctx);
  const reader = await readerOf(ctx);
  const rows = await ctx.tx.select().from(intranetLibraryItem).where(and(eq(intranetLibraryItem.organizationId, ctx.organization.id),
    input.manage ? undefined : eq(intranetLibraryItem.state, 'published'))).orderBy(asc(intranetLibraryItem.id));
  const items: { row: Item; revision: Revision }[] = [];
  for (const row of rows) {
    if (!(input.manage ? await manages(ctx, row) : await seesItem(ctx, reader, row, folders))) continue;
    const revision = await revisionOf(ctx, row, input.manage ? row.draftId ?? row.currentId : row.currentId);
    if (!revision || (!input.manage && revision.policyId && !await readablePolicy(ctx, revision))) continue;
    items.push({ row, revision });
  }
  return { items, folders };
}

export const library = defineQuery('intranet.library', async (ctx, input: { folderId?: Id; locale?: string; tab?: 'items' | 'articles'; manage?: boolean; allFolders?: boolean }) => {
  const permission = input.manage ? MANAGE_LIBRARY : INTRANET_VIEW;
  if (!ctx.can(permission)) throw noPermission(permission);
  if (input.tab === 'articles') {
    const reader = await readerOf(ctx);
    const articles = libraryOpen(ctx, reader) ? await publishedArticles(ctx, input.locale ? { locale: input.locale } : {}) : [];
    return { folders: [], path: [], items: [], articles };
  }
  const { items, folders } = await visibleLibraryItems(ctx, input);
  const counts = new Map<Id, number>();
  for (const { row } of items) {
    for (const folder of pathOf(folders, row.folderId)) counts.set(folder.id, (counts.get(folder.id) ?? 0) + 1);
  }
  if (input.folderId && (!folders.has(input.folderId) || (!input.manage && !counts.has(input.folderId)))) throw missing();
  const folderView = (folder: NonNullable<ReturnType<typeof folders.get>>) => ({
    id: folder.id, name: folder.name, parentId: folder.parentId, version: folder.version, count: counts.get(folder.id) ?? 0,
  });
  return {
    folders: [...folders.values()].filter(folder => (input.manage || counts.has(folder.id)) && ((input.manage && input.allFolders) || folder.parentId === (input.folderId ?? null)))
      .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).map(folderView),
    path: input.folderId ? pathOf(folders, input.folderId).map(folderView) : [],
    items: items.filter(({ row }) => (input.manage && !input.folderId) || row.folderId === input.folderId).map(({ row, revision }) => ({
      id: row.id, folderId: row.folderId, kind: row.kind, state: row.state, version: row.version,
      ...(input.manage ? { reviewBy: row.reviewBy } : {}), ...variantOf(revision, input.locale),
    })), articles: [],
  };
});
