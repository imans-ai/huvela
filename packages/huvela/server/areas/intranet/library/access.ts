import { and, eq, isNotNull } from 'drizzle-orm';
import { covers } from '../../../kernel/access';
import type { SubjectAuthorizer } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { spaceOpen } from '../publications/domain/visibility';
import { INTRANET_VIEW } from '../publications/kinds';
import { type Subject, matches, readerOf } from '../publications/visibility';
import { intranetLibraryFolder, intranetLibraryItem, intranetLibraryRevision } from './schema';

export const MANAGE_LIBRARY = 'huvela.intranet.library_manage';
export const libraryItemKind = defineSubjectKind('intranet_library_item');
export const libraryFolderKind = defineSubjectKind('intranet_library_folder');
export type Item = typeof intranetLibraryItem.$inferSelect;
export type Folder = typeof intranetLibraryFolder.$inferSelect;
export type Revision = typeof intranetLibraryRevision.$inferSelect;

export const missing = () => new HuvelaError('not_found', { params: { subject: 'library_item' } });
export const refuseLibrary = (code: 'invalid_input' | 'no_access' | 'domain_rule_violated', rule: string) =>
  new HuvelaError(code, { i18nKey: `huvela.intranetLibrary.errors.${rule}`, details: { rule } });

export const folderWhere = (ctx: OperationContext, id: Id) => and(eq(intranetLibraryFolder.organizationId, ctx.organization.id), eq(intranetLibraryFolder.id, id));
export const itemWhere = (ctx: OperationContext, id: Id) => and(eq(intranetLibraryItem.organizationId, ctx.organization.id), eq(intranetLibraryItem.id, id));

export async function foldersOf(ctx: OperationContext) {
  const rows = await ctx.tx.select().from(intranetLibraryFolder).where(eq(intranetLibraryFolder.organizationId, ctx.organization.id));
  return new Map(rows.map(row => [row.id, row]));
}

export function pathOf(folders: ReadonlyMap<Id, Folder>, folderId: Id) {
  const path: Folder[] = [];
  const seen = new Set<Id>();
  let id: Id | null = folderId;
  while (id) {
    const row = folders.get(id);
    if (!row || seen.has(id)) return [];
    seen.add(id);
    path.unshift(row);
    id = row.parentId;
  }
  return path;
}

export function libraryOpen(ctx: OperationContext, reader: Subject) {
  return ctx.can(INTRANET_VIEW) && spaceOpen(reader.viewer, { kind: 'company', member: false }) === null;
}

export async function manages(ctx: OperationContext, row: Pick<Item, 'legalEntityId' | 'stewardUnitId'>) {
  return ctx.can(MANAGE_LIBRARY) && await covers(ctx, {
    capability: MANAGE_LIBRARY,
    scope: { legalEntityIds: [row.legalEntityId], ...(row.stewardUnitId ? { unitIds: [row.stewardUnitId] } : {}) },
    classes: [],
  });
}

export async function stewardOf(ctx: OperationContext, row: Pick<Item, 'stewardPersonId' | 'stewardUnitId'>, on: Subject['on']) {
  if (row.stewardUnitId) {
    const head = await people(ctx).unitHead(ctx, { unitId: row.stewardUnitId, on });
    if (!head) return null;
    return (await people(ctx).employment(ctx, { relationshipId: head }))?.personId ?? null;
  }
  return row.stewardPersonId;
}

export async function edits(ctx: OperationContext, reader: Subject, row: Item) {
  return await manages(ctx, row) || (libraryOpen(ctx, reader) && reader.personId !== null && reader.personId === await stewardOf(ctx, row, reader.on));
}

/** The Company Space stage/kind rule plus the intersection of all folder and item Audiences. */
export async function seesItem(ctx: OperationContext, reader: Subject, row: Item, folders: ReadonlyMap<Id, Folder>) {
  if (!libraryOpen(ctx, reader) || row.state !== 'published' || !row.currentId) return false;
  const path = pathOf(folders, row.folderId);
  if (!path.length) return false;
  for (const version of [...path.map(folder => folder.audienceVersionId), row.audienceVersionId]) {
    if (version && !await matches(ctx, reader, version)) return false;
  }
  return true;
}

export const authorizeLibraryDocument: SubjectAuthorizer = async (ctx, { subjectId, documentId }) => {
  const [row] = await ctx.tx.select().from(intranetLibraryItem).where(itemWhere(ctx, subjectId));
  if (!row) return 'denied';
  const reader = await readerOf(ctx);
  const editable = await edits(ctx, reader, row);
  if (!editable && !await seesItem(ctx, reader, row, await foldersOf(ctx))) return 'denied';
  const [ref] = await ctx.tx.select({ id: intranetLibraryRevision.id }).from(intranetLibraryRevision).where(and(
    eq(intranetLibraryRevision.organizationId, ctx.organization.id), eq(intranetLibraryRevision.itemId, row.id),
    eq(intranetLibraryRevision.documentId, documentId),
    editable ? undefined : eq(intranetLibraryRevision.id, row.currentId!),
    editable ? undefined : isNotNull(intranetLibraryRevision.publishedAt),
  ));
  return ref ? 'allowed' : 'denied';
};
