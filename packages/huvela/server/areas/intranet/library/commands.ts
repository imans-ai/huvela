import { and, desc, eq, sql } from 'drizzle-orm';
import { defineAudience } from '../../../kernel/audience';
import { recordAuditEvent } from '../../../kernel/audit';
import { type UploadedFile, listPolicies, storeDocumentFor } from '../../../kernel/documents';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { foldSearchText } from '../../../kernel/nav';
import { relationshipFacts } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { planAttachments } from '../publications/attachments';
import { noPermission } from '../publications/errors';
import { readerOf } from '../publications/visibility';
import { MANAGE_LIBRARY, edits, folderWhere, foldersOf, itemWhere, libraryFolderKind, libraryItemKind, manages, missing, pathOf, refuseLibrary, stewardOf } from './access';
import { itemView, revisionOf } from './queries';
import { planLibraryReview } from './maintenance';
import { type LibraryVariant, intranetLibraryFolder, intranetLibraryItem, intranetLibraryRevision } from './schema';

function text(value: string, max: number) {
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > max) throw refuseLibrary('invalid_input', 'invalid_text');
  return cleaned;
}

async function audienceVersion(ctx: CommandContext, definition: unknown, current: Id | null) {
  if (definition === undefined) return current;
  if (!ctx.can('huvela.audiences.use')) throw noPermission('huvela.audiences.use');
  return definition === null ? null : (await defineAudience(ctx, { definition, owner: 'intranet' })).version;
}

export const saveFolder = defineCommand('intranet.saveFolder', async (ctx, input: { id?: Id; newId?: Id; name: string; parentId?: Id | null; audience?: unknown; position?: number }) => {
  if (!ctx.can(MANAGE_LIBRARY)) throw noPermission(MANAGE_LIBRARY);
  // Serialise tree edits, including concurrent reparentings of previously unrelated folders.
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`intranet.library:${ctx.organization.id}`}))`);
  const folders = await foldersOf(ctx);
  const prior = input.id ? folders.get(input.id) : undefined;
  if (input.id && !prior) throw missing();
  if (prior) ctx.expectVersion(prior.version);
  const id = prior?.id ?? input.newId ?? newId();
  const parentId = input.parentId === undefined ? prior?.parentId ?? null : input.parentId;
  if (parentId) {
    const path = pathOf(folders, parentId);
    if (!path.length || parentId === id || path.some(folder => folder.id === id)) throw refuseLibrary('invalid_input', 'invalid_parent');
  }
  const position = input.position ?? prior?.position ?? 0;
  if (!Number.isInteger(position) || position < 0 || position > 10000) throw refuseLibrary('invalid_input', 'invalid_position');
  const audienceVersionId = await audienceVersion(ctx, input.audience, prior?.audienceVersionId ?? null);
  const values = { name: text(input.name, 150), parentId, audienceVersionId, position, version: (prior?.version ?? 0) + 1 };
  if (prior) await ctx.tx.update(intranetLibraryFolder).set(values).where(folderWhere(ctx, id));
  else await ctx.tx.insert(intranetLibraryFolder).values({ id, organizationId: ctx.organization.id, ...values });
  await recordAuditEvent(ctx, { action: 'intranet.library_folder.saved', subject: { kind: libraryFolderKind, id }, changes: [
    { table: intranetLibraryFolder, id, fields: [intranetLibraryFolder.name, intranetLibraryFolder.parentId, intranetLibraryFolder.audienceVersionId, intranetLibraryFolder.position] },
  ] });
  return { id, ...values };
});

export interface SaveLibraryItemInput {
  id?: Id;
  newId?: Id;
  folderId?: Id;
  legalEntityId?: Id;
  kind?: typeof intranetLibraryItem.$inferSelect.kind;
  stewardPersonId?: Id | null;
  stewardUnitId?: Id | null;
  audience?: unknown;
  reviewBy?: LocalDate | null;
  title?: string;
  summary?: string;
  variants?: readonly LibraryVariant[];
  file?: UploadedFile;
  display?: UploadedFile | null;
  thumb?: UploadedFile | null;
  altText?: string | null;
  url?: string;
  policyId?: Id;
}

async function lockItem(ctx: CommandContext, id: Id) {
  const [row] = await ctx.tx.select().from(intranetLibraryItem).where(itemWhere(ctx, id)).for('update');
  if (!row) throw missing();
  return row;
}

function variantsOf(input: SaveLibraryItemInput, previous: readonly LibraryVariant[] | undefined) {
  const variants = input.variants ?? (input.title === undefined ? previous : [{ locale: 'pt-br', title: input.title, summary: input.summary ?? '' }]);
  if (!variants?.length || variants.length > 10 || new Set(variants.map(variant => variant.locale)).size !== variants.length) throw refuseLibrary('invalid_input', 'invalid_variants');
  return variants.map(({ locale, title, summary }) => {
    if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/u.test(locale) || summary.length > 4000) throw refuseLibrary('invalid_input', 'invalid_variants');
    return { locale, title: text(title, 200), summary: summary.trim() };
  });
}

function httpsUrl(value: string) {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password || value.length > 2000) throw refuseLibrary('invalid_input', 'invalid_link');
  return url.href;
}

export const saveLibraryItem = defineCommand('intranet.saveLibraryItem', async (ctx, input: SaveLibraryItemInput) => {
  const prior = input.id ? await lockItem(ctx, input.id) : null;
  const reader = await readerOf(ctx);
  const id = prior?.id ?? input.newId ?? newId();
  const kind = prior?.kind ?? input.kind;
  const legalEntityId = prior?.legalEntityId ?? input.legalEntityId;
  const folderId = prior?.folderId ?? input.folderId;
  const stewardPersonId = input.stewardPersonId === undefined ? prior?.stewardPersonId ?? null : input.stewardPersonId;
  const stewardUnitId = input.stewardUnitId === undefined ? prior?.stewardUnitId ?? null : input.stewardUnitId;
  const reviewBy = input.reviewBy === undefined ? prior?.reviewBy ?? null : input.reviewBy;
  if (!kind || !legalEntityId || !folderId) throw refuseLibrary('invalid_input', 'item_details_required');
  const manager = await manages(ctx, { legalEntityId, stewardUnitId }) && (!prior || await manages(ctx, prior));
  if (!manager && (!prior || input.stewardPersonId !== undefined || input.stewardUnitId !== undefined || input.audience !== undefined || input.reviewBy !== undefined || input.policyId !== undefined || !await edits(ctx, reader, prior))) {
    throw refuseLibrary('no_access', 'cannot_edit');
  }
  if (prior) ctx.expectVersion(prior.version);
  if (prior?.state === 'archived') throw refuseLibrary('domain_rule_violated', 'archived');
  if (!prior) {
    await getLegalEntity(ctx, { id: legalEntityId });
    if (!(await foldersOf(ctx)).has(folderId)) throw missing();
  }
  if (!prior || input.stewardPersonId !== undefined || input.stewardUnitId !== undefined) {
    const steward = await stewardOf(ctx, { stewardPersonId, stewardUnitId }, reader.on);
    if (Boolean(stewardPersonId) === Boolean(stewardUnitId) || !steward || !(await relationshipFacts(ctx, { on: reader.on, personIds: [steward] })).some(fact => fact.legalEntityId === legalEntityId)) {
      throw refuseLibrary('invalid_input', 'invalid_steward');
    }
  }
  const audienceVersionId = await audienceVersion(ctx, input.audience, prior?.audienceVersionId ?? null);
  const source = prior ? await revisionOf(ctx, prior, prior.draftId ?? prior.currentId) : null;
  const variants = variantsOf(input, source?.variants);
  let documentId = source?.documentId ?? null;
  let documentVersionId = source?.documentVersionId ?? null;
  let altText = source?.altText ?? null;
  let url = source?.url ?? null;
  let policyId = source?.policyId ?? null;
  let policyDocumentId = source?.policyDocumentId ?? null;
  if ((input.file && kind !== 'document') || (input.url !== undefined && kind !== 'link') || (input.policyId !== undefined && kind !== 'policy_reference')) throw refuseLibrary('invalid_input', 'item_details_required');
  if (kind === 'document' && input.file) {
    const [file] = planAttachments({ inputs: [{ file: input.file, display: input.display ?? null, thumb: input.thumb ?? null, altText: input.altText ?? null }], current: [], owner: 'version' }).items;
    if (!file || !('upload' in file)) throw refuseLibrary('invalid_input', 'file_required');
    altText = file.altText;
    // Documents delegates at Document granularity. A new file uses its own Document so a
    // current file never confers access to another Library revision via a generic read link.
    const stored = await storeDocumentFor(ctx, {
      type: 'library_item', dataClass: 'internal_content', legalEntityId, subject: { kind: libraryItemKind, id }, file: input.file,
      renditions: { ...(input.display ? { display: input.display } : {}), ...(input.thumb ? { thumb: input.thumb } : {}) },
    });
    documentId = stored.id;
    documentVersionId = stored.current?.id ?? null;
  }
  if (kind === 'document' && !documentVersionId) throw refuseLibrary('invalid_input', 'file_required');
  if (kind === 'link') url = httpsUrl(input.url ?? url ?? '');
  if (kind === 'policy_reference' && input.policyId) {
    const policy = (await listPolicies(ctx, {})).find(item => item.id === input.policyId && item.legalEntityId === legalEntityId && item.currentVersionId);
    if (!policy) throw refuseLibrary('invalid_input', 'invalid_policy');
    policyId = policy.id;
    policyDocumentId = policy.documentId;
  }
  if (kind === 'policy_reference' && !policyId) throw refuseLibrary('invalid_input', 'invalid_policy');
  const [latest] = await ctx.tx.select({ number: intranetLibraryRevision.number }).from(intranetLibraryRevision)
    .where(and(eq(intranetLibraryRevision.organizationId, ctx.organization.id), eq(intranetLibraryRevision.itemId, id))).orderBy(desc(intranetLibraryRevision.number)).limit(1);
  const draftId = newId();
  const values = { stewardPersonId, stewardUnitId, reviewBy, audienceVersionId, draftId, version: (prior?.version ?? 0) + 1 };
  if (!prior) await ctx.tx.insert(intranetLibraryItem).values({ id, organizationId: ctx.organization.id, folderId, kind, legalEntityId, ...values });
  else await ctx.tx.update(intranetLibraryItem).set(values).where(itemWhere(ctx, id));
  await ctx.tx.insert(intranetLibraryRevision).values({
    id: draftId, organizationId: ctx.organization.id, itemId: id, number: (latest?.number ?? 0) + 1, documentId, documentVersionId, altText, url, policyId, policyDocumentId,
    variants, searchText: foldSearchText(variants.map(variant => `${variant.title} ${variant.summary}`).join('\n')),
  });
  await recordAuditEvent(ctx, { action: 'intranet.library_item.saved', subject: { kind: libraryItemKind, id }, changes: [
    { table: intranetLibraryItem, id, fields: [intranetLibraryItem.draftId, intranetLibraryItem.stewardPersonId, intranetLibraryItem.stewardUnitId, intranetLibraryItem.reviewBy, intranetLibraryItem.audienceVersionId] },
    { table: intranetLibraryRevision, id: draftId, fields: [intranetLibraryRevision.documentId, intranetLibraryRevision.variants, intranetLibraryRevision.url, intranetLibraryRevision.policyId] },
  ] });
  const [row] = await ctx.tx.select().from(intranetLibraryItem).where(itemWhere(ctx, id));
  if (row && reviewBy !== prior?.reviewBy) await planLibraryReview(ctx, row);
  return itemView(ctx, reader, row!, true);
});

export const publishLibraryVersion = defineCommand('intranet.publishLibraryVersion', async (ctx, input: { id: Id; changeNote?: string | null }) => {
  const row = await lockItem(ctx, input.id);
  const reader = await readerOf(ctx);
  if (!await edits(ctx, reader, row)) throw refuseLibrary('no_access', 'cannot_edit');
  ctx.expectVersion(row.version);
  if (row.state === 'archived') throw refuseLibrary('domain_rule_violated', 'archived');
  const draft = await revisionOf(ctx, row, row.draftId);
  if (!draft) throw refuseLibrary('domain_rule_violated', 'no_draft');
  const changeNote = input.changeNote?.trim() || null;
  if ((changeNote?.length ?? 0) > 2000 || (row.currentId && !changeNote)) throw refuseLibrary('invalid_input', 'change_note_required');
  const publishedAt = ctx.clock.now();
  await ctx.tx.update(intranetLibraryRevision).set({ publishedAt, changeNote }).where(and(eq(intranetLibraryRevision.organizationId, ctx.organization.id), eq(intranetLibraryRevision.id, draft.id)));
  const values = { currentId: draft.id, draftId: null, state: 'published' as const, version: row.version + 1 };
  await ctx.tx.update(intranetLibraryItem).set(values).where(itemWhere(ctx, row.id));
  await recordAuditEvent(ctx, { action: 'intranet.library_item.published', subject: { kind: libraryItemKind, id: row.id }, changes: [
    { table: intranetLibraryItem, id: row.id, fields: [intranetLibraryItem.state, intranetLibraryItem.currentId, intranetLibraryItem.draftId] },
    { table: intranetLibraryRevision, id: draft.id, fields: [intranetLibraryRevision.publishedAt, intranetLibraryRevision.changeNote] },
  ] });
  await planLibraryReview(ctx, { ...row, ...values });
  return itemView(ctx, reader, { ...row, ...values }, true);
});

export const moveLibraryItem = defineCommand('intranet.moveLibraryItem', async (ctx, input: { id: Id; folderId: Id }) => {
  const row = await lockItem(ctx, input.id);
  if (!await manages(ctx, row)) throw refuseLibrary('no_access', 'cannot_edit');
  ctx.expectVersion(row.version);
  if (row.state === 'archived') throw refuseLibrary('domain_rule_violated', 'archived');
  if (!(await foldersOf(ctx)).has(input.folderId)) throw missing();
  const values = { folderId: input.folderId, version: row.version + 1 };
  await ctx.tx.update(intranetLibraryItem).set(values).where(itemWhere(ctx, row.id));
  await recordAuditEvent(ctx, { action: 'intranet.library_item.moved', subject: { kind: libraryItemKind, id: row.id }, changes: [{ table: intranetLibraryItem, id: row.id, fields: [{ column: intranetLibraryItem.folderId, from: row.folderId, to: input.folderId }] }] });
  return { id: row.id, ...values };
});

export const archiveLibraryItem = defineCommand('intranet.archiveLibraryItem', async (ctx, input: { id: Id }) => {
  const row = await lockItem(ctx, input.id);
  if (!await manages(ctx, row)) throw refuseLibrary('no_access', 'cannot_edit');
  ctx.expectVersion(row.version);
  const values = { state: 'archived' as const, version: row.version + 1 };
  await ctx.tx.update(intranetLibraryItem).set(values).where(itemWhere(ctx, row.id));
  await recordAuditEvent(ctx, { action: 'intranet.library_item.archived', subject: { kind: libraryItemKind, id: row.id }, changes: [{ table: intranetLibraryItem, id: row.id, fields: [intranetLibraryItem.state] }] });
  return { id: row.id, ...values };
});
