/**
 * Documents and their versions: storing, issuing, rejecting, superseding, reading and read links.
 * Every read goes through the access module with the Document's own Data Class; every write is
 * authorised under `huvela.documents.manage` for that class, except the draft a person uploads for
 * a request addressed to them (`requests.ts`).
 *
 * - `storeDocument` creates a Document and its first version (issued at once unless `issue: false`).
 * - `storeVersion` adds a version; after the first issue it supersedes the issued one and states why.
 * - `issueVersion` makes a draft Evidence: immutable, its hash in the Evidence
 *   Chain, the version in force. `rejectVersion` closes a draft with a reason (upload review).
 * - Reads: `getDocument`, `documentsOf`, `expiringDocuments`; `readLink` issues a short-lived link
 *   and writes the access-log entry of that issuance; `readLinks` does it for a page of versions at
 *   once. A Document attached to a record whose kind has a subject authorizer is decided by the
 *   owning module instead (`subjects.ts`).
 * - A version may carry named renditions (`display`, `thumb`) beside its original, stored with it
 *   and read through the same check.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type SQL, and, asc, desc, eq, getTableColumns, inArray, isNotNull, lte, ne, notInArray, sql } from 'drizzle-orm';
import { type DataClass, authorize, linkedPersonOf, readWithAccess } from '../access';
import { type QueryDescriptor, appendEvidence, recordAuditEvent } from '../audit';
import { resolveCatalogItem } from '../catalog';
import { HuvelaError } from '../errors';
import { type CommandContext, type Context, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, type SubjectKind, newId, subjectKinds } from '../ids';
import { people } from '../people-port';
import { activeOnly, admitRead } from '../privacy';
import { LocalDate, TimeZone, today } from '../time';
import { type ClinicalRefusal, type ClinicalReview, issuable, reviewAfterRejection, reviewAfterUpload } from './domain/clinical';
import { UPLOAD_TYPES, type UploadType } from './domain/files';
import { EXPIRY_LEAD_DAYS, type ExpiryStatus, type LifecycleRefusal, afterReview, expiryStatus, newVersion, review } from './domain/lifecycle';
import { DERIVED_RENDITIONS, type DerivedRendition, type Rendition, typeClassRefusal } from './domain/renditions';
import { MANAGE, SELF, VIEW, documentKind, documentType } from './kinds';
import { acceptanceRequest, document, documentRendition, documentRequest, documentVersion } from './schema';
import { type DocumentFile, type ReadLink, checkRendition, linkTo, storeBytes, storeRendition } from './storage';
import { type SubjectAction, isDelegated, notDelegated, readDelegated } from './subjects';

/** The Processing Registry activity of every Document (`privacy.ts`). */
export const DOCUMENT_ACTIVITY = 'documents.document';
/** The retention rule a Document gets when the caller names none (labour records, in the pack). */
export const DEFAULT_RETENTION_RULE = 'labour.records';

type DocumentRow = typeof document.$inferSelect;

/** Another record a Document belongs to: a registered subject kind and its id. */
export interface DocumentSubject {
  readonly kind: string;
  readonly id: Id;
}
type VersionRow = typeof documentVersion.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Views

/** One version as a screen sees it: never its storage key. */
export interface VersionView {
  readonly id: Id;
  readonly number: number;
  readonly state: VersionRow['state'];
  readonly origin: VersionRow['origin'];
  readonly mediaType: string;
  readonly sizeBytes: number;
  readonly fileName: string;
  /** SHA-256 of the stored bytes: what the Evidence Chain holds for an issued version. */
  readonly sha256: string;
  /** Uploaded write-only: whoever stored it is never served its content. */
  readonly writeOnly: boolean;
  readonly supersedesId: Id | null;
  readonly reason: string | null;
  readonly createdAt: string;
  readonly issuedAt: string | null;
  readonly rejectedAt: string | null;
  readonly rejectionReason: string | null;
}

export interface DocumentView {
  readonly id: Id;
  readonly type: string;
  readonly title: string | null;
  readonly dataClass: DataClass;
  readonly personId: Id | null;
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id;
  /** Another record it belongs to, when it is not just the Person's. */
  readonly subject: DocumentSubject | null;
  readonly state: DocumentRow['state'];
  readonly retentionRule: string;
  readonly expiresOn: LocalDate | null;
  /** On the date of the reading. */
  readonly expiry: ExpiryStatus;
  /** The issued version in force. */
  readonly current: VersionView | null;
  /** A version waiting to be issued or rejected. */
  readonly draft: VersionView | null;
  /**
   * The clinical review of an uploaded file: `pending` until a staff member confirms it has no
   * clinical content or flags it (`flagged` raised the class to `health_clinical`); `null` when
   * none was needed.
   */
  readonly clinicalReview: ClinicalReview | null;
  readonly createdAt: string;
  readonly version: number;
}

export interface DocumentDetail extends DocumentView {
  /** Every version, newest first. */
  readonly versions: readonly VersionView[];
  /** The Person's everyday name, when the Document is about one. */
  readonly personName: string | null;
}

function versionView(row: VersionRow): VersionView {
  return {
    id: row.id,
    number: row.number,
    state: row.state,
    origin: row.origin,
    mediaType: row.mediaType,
    sizeBytes: row.sizeBytes,
    fileName: row.fileName,
    sha256: row.sha256,
    writeOnly: row.writeOnly,
    supersedesId: row.supersedesId,
    reason: row.reason,
    createdAt: row.createdAt,
    issuedAt: row.issuedAt,
    rejectedAt: row.rejectedAt,
    rejectionReason: row.rejectionReason,
  };
}

export const readingDate = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);

function documentView(ctx: Context, row: DocumentRow, versions: readonly VersionRow[]): DocumentView {
  const own = versions.filter(version => version.documentId === row.id);
  const current = own.find(version => version.id === row.currentVersionId) ?? null;
  const draft = own.find(version => version.state === 'draft') ?? null;
  return {
    id: row.id,
    type: row.typeCode,
    title: row.title,
    dataClass: row.dataClass,
    personId: row.personId,
    relationshipId: row.employmentRelationshipId,
    legalEntityId: row.legalEntityId,
    subject: row.subjectKind && row.subjectId ? { kind: row.subjectKind, id: row.subjectId } : null,
    state: row.state,
    retentionRule: row.retentionRule,
    expiresOn: row.expiresOn,
    expiry: expiryStatus(row.expiresOn, readingDate(ctx)),
    current: current ? versionView(current) : null,
    draft: draft ? versionView(draft) : null,
    clinicalReview: row.clinicalReview,
    createdAt: row.createdAt,
    version: row.version,
  };
}

async function versionsOf(ctx: OperationContext, documentIds: readonly Id[]): Promise<VersionRow[]> {
  if (documentIds.length === 0) return [];
  return ctx.tx.select().from(documentVersion)
    .where(and(eq(documentVersion.organizationId, ctx.organization.id), inArray(documentVersion.documentId, [...documentIds])))
    .orderBy(desc(documentVersion.number));
}

export async function viewsOf(ctx: OperationContext, rows: readonly DocumentRow[]): Promise<DocumentView[]> {
  const versions = await versionsOf(ctx, rows.map(row => row.id));
  return rows.map(row => documentView(ctx, row, versions));
}

// ---------------------------------------------------------------------------------------------
// Errors

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: LifecycleRefusal | ClinicalRefusal | string, fields: readonly string[] = [], params: Record<string, string | number> = {}): HuvelaError {
  return new HuvelaError(code, {
    i18nKey: `huvela.documents.errors.${rule}`,
    params,
    message: `documents: ${rule}`,
    details: { rule: `documents.${rule}`, fields },
  });
}

export const notFound = (subject: 'document' | 'document_version' | 'document_request' | 'document_rendition') =>
  new HuvelaError('not_found', { params: { subject }, message: `documents: no ${subject}` });

export function actorId(ctx: Context): string {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? ctx.actor.principalId;
}

// ---------------------------------------------------------------------------------------------
// Reading through the access module

const accessSubject = { person: document.personId, relationship: document.employmentRelationshipId, legalEntity: document.legalEntityId };
const DOCUMENT_FIELDS = Object.keys(getTableColumns(document)).filter(key => key !== 'id');

interface DocumentRead {
  readonly capability: PermissionCode;
  readonly where: SQL | undefined;
  readonly selfOnly?: boolean;
  /** What the reader does: opening one Document, listing them, or getting a read link. */
  readonly action: SubjectAction;
  readonly describe?: QueryDescriptor;
}

/**
 * Reads Documents: those attached to a record whose kind has a subject authorizer are decided by
 * the owning module (`subjects.ts`); the others go through the access module, one read per Data
 * Class present, so each Document is projected and logged by its own class. A Document whose class
 * the reader's rule lacks is left out whole: nothing about it is returned.
 */
async function readDocuments(ctx: OperationContext, input: DocumentRead): Promise<DocumentRow[]> {
  const base = and(eq(document.organizationId, ctx.organization.id), input.where, notDelegated());
  const classes = await ctx.tx.selectDistinct({ dataClass: document.dataClass }).from(document).where(base);
  const found: DocumentRow[] = await readDelegated(ctx, { where: input.where, action: input.action, ...(input.describe ? { describe: input.describe } : {}) });
  for (const { dataClass } of classes) {
    const rows = await readWithAccess<DocumentRow>(ctx, {
      capability: input.capability,
      subjectKind: documentKind,
      subject: accessSubject,
      tables: document,
      fields: Object.fromEntries(DOCUMENT_FIELDS.map(key => [key, [dataClass]])),
      ...(input.selfOnly ? { selfOnly: true } : {}),
      ...(input.action === 'download' ? { purpose: 'download' as const } : {}),
      ...(input.describe ? { describe: input.describe } : {}),
      query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(document), ...select })
        .from(document)
        .where(and(base, eq(document.dataClass, dataClass), where))
        .orderBy(desc(document.createdAt)) as unknown as Promise<DocumentRow[]>,
    });
    for (const row of rows) {
      if (row.accessHidden.length === 0) found.push(row as unknown as DocumentRow);
    }
  }
  return found.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The capability a reader uses for one Document: theirs to view others', else their own only. */
const readerCapability = (ctx: OperationContext): { capability: PermissionCode; selfOnly: boolean } =>
  (ctx.can(VIEW) ? { capability: VIEW, selfOnly: false } : { capability: SELF, selfOnly: true });

/**
 * One Document the reader may see, after admitting a read of a restricted record; `not_found`
 * otherwise. A Document attached to a record with a subject authorizer is admitted for anyone but
 * the Person it is about, since the owning module, not the self rule, let the reader in.
 */
async function readableDocument(ctx: OperationContext, input: { id: Id; action: 'read' | 'download'; reason?: string | null }): Promise<DocumentRow> {
  const reader = readerCapability(ctx);
  const [row] = await readDocuments(ctx, { ...reader, where: eq(document.id, input.id), action: input.action });
  if (!row) throw notFound('document');
  const byOthers = isDelegated(row.subjectKind) ? row.personId !== await linkedPersonOf(ctx) : !reader.selfOnly;
  if (byOthers && row.personId !== null) {
    await admitRead(ctx, { activity: DOCUMENT_ACTIVITY, legalEntityId: row.legalEntityId, personId: row.personId, dataClasses: [row.dataClass], reason: input.reason ?? null });
  }
  return row;
}

export interface GetDocumentInput {
  readonly id: Id;
  /** Why a retained-restricted record is read; required only then. */
  readonly reason?: string | null;
}

/** One Document with every version, for a reader who may see it (their own, or under `huvela.documents.view`). */
export const getDocument = defineQuery('documents.get', async (ctx, input: GetDocumentInput): Promise<DocumentDetail> => {
  const row = await readableDocument(ctx, { id: input.id, action: 'read', reason: input.reason ?? null });
  const versions = await versionsOf(ctx, [row.id]);
  const names = row.personId ? await people(ctx).displayNames(ctx, { personIds: [row.personId], purpose: 'everyday' }) : new Map<Id, string>();
  return {
    ...documentView(ctx, row, versions),
    versions: versions.map(versionView),
    personName: row.personId ? names.get(row.personId) ?? null : null,
  };
});

export interface DocumentsOfInput {
  readonly personId?: Id | null;
  readonly relationshipId?: Id | null;
  readonly subject?: DocumentSubject | null;
}

/** The Documents of a subject (a Person, a relationship, or another record) the reader may see, newest first; restricted records are left out. */
export const documentsOf = defineQuery('documents.of', async (ctx, input: DocumentsOfInput): Promise<DocumentView[]> => {
  const conditions = [
    input.personId ? eq(document.personId, input.personId) : undefined,
    input.relationshipId ? eq(document.employmentRelationshipId, input.relationshipId) : undefined,
    input.subject ? and(eq(document.subjectKind, input.subject.kind as SubjectKind), eq(document.subjectId, input.subject.id)) : undefined,
  ].filter((condition): condition is SQL => condition !== undefined);
  if (conditions.length === 0) throw refuse('invalid_input', 'subject_required', ['personId']);
  const rows = await readDocuments(ctx, {
    capability: VIEW,
    action: 'list',
    where: and(...conditions, activeOnly(ctx, { activity: DOCUMENT_ACTIVITY, person: document.personId, legalEntity: document.legalEntityId })),
    describe: { query: 'documents.of' },
  });
  return viewsOf(ctx, rows);
});

export interface ExpiringInput {
  /** Days ahead to look; default 30. Expired Documents are always included. */
  readonly withinDays?: number;
  readonly legalEntityId?: Id | null;
}

/** Issued Documents expired or expiring within the days given, soonest first, that the reader may see. */
export const expiringDocuments = defineQuery('documents.expiring', async (ctx, input: ExpiringInput): Promise<DocumentView[]> => {
  const until = LocalDate.addDays(readingDate(ctx), input.withinDays ?? EXPIRY_LEAD_DAYS);
  const rows = await readDocuments(ctx, {
    capability: VIEW,
    action: 'list',
    where: and(
      eq(document.state, 'issued'),
      isNotNull(document.expiresOn),
      lte(document.expiresOn, until),
      input.legalEntityId ? eq(document.legalEntityId, input.legalEntityId) : undefined,
      activeOnly(ctx, { activity: DOCUMENT_ACTIVITY, person: document.personId, legalEntity: document.legalEntityId }),
    ),
    describe: { query: 'documents.expiring' },
  });
  const views = await viewsOf(ctx, rows);
  return views.sort((a, b) => (a.expiresOn ?? '').localeCompare(b.expiresOn ?? ''));
});

/**
 * The reader's own Documents (the self rule only), newest first, without those holding a version
 * the reader uploaded write-only (`sentDocuments` lists those).
 */
export async function ownDocuments(ctx: OperationContext, personId: Id): Promise<DocumentView[]> {
  const sent = ctx.tx.select({ documentId: documentVersion.documentId }).from(documentVersion)
    .where(and(eq(documentVersion.organizationId, ctx.organization.id), eq(documentVersion.writeOnly, true), eq(documentVersion.storedBy, actorId(ctx))));
  const rows = await readDocuments(ctx, { capability: SELF, selfOnly: true, action: 'list', where: and(eq(document.personId, personId), notInArray(document.id, sent)) });
  return viewsOf(ctx, rows);
}

/** One file the reader uploaded write-only: that it was sent and where it stands, never its content. */
export interface SentDocument {
  readonly documentId: Id;
  readonly versionId: Id;
  readonly type: string;
  readonly sentAt: string;
  /** The version's state: waiting for review, issued or rejected. */
  readonly state: VersionRow['state'];
}

/**
 * The files the reader uploaded write-only, newest first, whatever their Document's class is now
 * (a flag that raised it to `health_clinical` does not hide that the file was sent). No access
 * check: it is the reader's own act, and nothing of the content, title or file name is returned.
 */
export async function sentDocuments(ctx: OperationContext): Promise<SentDocument[]> {
  const rows = await ctx.tx.select({
    documentId: documentVersion.documentId,
    versionId: documentVersion.id,
    type: document.typeCode,
    sentAt: documentVersion.createdAt,
    state: documentVersion.state,
  }).from(documentVersion)
    .innerJoin(document, and(eq(document.organizationId, documentVersion.organizationId), eq(document.id, documentVersion.documentId)))
    .where(and(eq(documentVersion.organizationId, ctx.organization.id), eq(documentVersion.writeOnly, true), eq(documentVersion.storedBy, actorId(ctx))))
    .orderBy(desc(documentVersion.createdAt));
  return rows;
}

export interface ReadLinkInput {
  readonly versionId: Id;
  /** Which rendition of the version; default its `original` file. */
  readonly rendition?: Rendition | null;
  /** Show an image in the browser instead of downloading it; other types always download. */
  readonly inline?: boolean;
  /** Why a retained-restricted record is read; required only then. */
  readonly reason?: string | null;
}

/**
 * A short-lived link to one version, for a reader who may see its Document. Issuing it is the read:
 * the access module checks the Document's class and writes the access-log entry then (`download`,
 * entry point `documents.readLink`); fetching the bytes later logs nothing more. A version the
 * reader may not see is `not_found`, as if it did not exist; a rejected draft is never served; a
 * version uploaded write-only is never served to whoever stored it (`write_only`). A rendition the
 * version does not hold is `not_found` (`document_rendition`); a rendition is only ever its own
 * version's.
 */
export const readLink = defineQuery('documents.readLink', async (ctx, input: ReadLinkInput): Promise<ReadLink> => {
  const [version] = await ctx.tx.select().from(documentVersion)
    .where(and(eq(documentVersion.organizationId, ctx.organization.id), eq(documentVersion.id, input.versionId)));
  if (!version || version.state === 'rejected') throw notFound('document_version');
  if (version.writeOnly && version.storedBy === actorId(ctx)) throw refuse('domain_rule_violated', 'write_only', ['versionId']);
  await readableDocument(ctx, { id: version.documentId, action: 'download', reason: input.reason ?? null });
  const rendition = derivedOf(input.rendition);
  if (rendition === null) return linkTo(ctx, { storageKey: version.storageKey, fileName: version.fileName, mediaType: version.mediaType, inline: input.inline ?? false });
  const [stored] = await renditionsOf(ctx, [version.id], rendition);
  if (!stored) throw notFound('document_rendition');
  return linkTo(ctx, { storageKey: stored.storageKey, fileName: renditionName(version, stored), mediaType: stored.mediaType, inline: input.inline ?? false });
});

/** How many versions one call of `readLinks` may ask for (a page of a feed or a list). */
export const READ_LINKS_LIMIT = 100;

export interface ReadLinksInput {
  readonly documentVersionIds: readonly Id[];
  /** Which rendition of each version; default its `original` file. */
  readonly rendition?: Rendition | null;
  /** Show images in the browser instead of downloading them. */
  readonly inline?: boolean;
}

/**
 * Read links for a page of versions in one call (the thumbnails of a feed page): one access check
 * for all of them (one authorizer question per distinct record, one access-log entry per class or
 * owning rule, as a listing), then one link per version the reader may see. A version the reader
 * may not see, a rejected draft, a version they uploaded write-only, a version of a restricted
 * record and a version without the rendition asked for are left out of the answer, as if they did
 * not exist; nothing says why.
 */
export const readLinks = defineQuery('documents.readLinks', async (ctx, input: ReadLinksInput): Promise<Readonly<Record<Id, ReadLink>>> => {
  const ids = [...new Set(input.documentVersionIds)];
  if (ids.length > READ_LINKS_LIMIT) throw refuse('invalid_input', 'too_many_links', ['documentVersionIds'], { limit: READ_LINKS_LIMIT });
  if (ids.length === 0) return {};
  const actor = actorId(ctx);
  const versions = (await ctx.tx.select().from(documentVersion)
    .where(and(eq(documentVersion.organizationId, ctx.organization.id), inArray(documentVersion.id, ids))))
    .filter(version => version.state !== 'rejected' && !(version.writeOnly && version.storedBy === actor));
  if (versions.length === 0) return {};
  const readable = await readDocuments(ctx, {
    ...readerCapability(ctx),
    action: 'download',
    where: and(
      inArray(document.id, [...new Set(versions.map(version => version.documentId))]),
      activeOnly(ctx, { activity: DOCUMENT_ACTIVITY, person: document.personId, legalEntity: document.legalEntityId }),
    ),
    describe: { query: 'documents.readLinks' },
  });
  const allowed = new Set(readable.map(row => row.id));
  const kept = versions.filter(version => allowed.has(version.documentId));
  const rendition = derivedOf(input.rendition);
  const stored = rendition === null ? [] : await renditionsOf(ctx, kept.map(version => version.id), rendition);
  const links: Record<Id, ReadLink> = {};
  for (const version of kept) {
    const inline = input.inline ?? false;
    if (rendition === null) {
      links[version.id] = await linkTo(ctx, { storageKey: version.storageKey, fileName: version.fileName, mediaType: version.mediaType, inline });
      continue;
    }
    const own = stored.find(item => item.versionId === version.id);
    if (own) links[version.id] = await linkTo(ctx, { storageKey: own.storageKey, fileName: renditionName(version, own), mediaType: own.mediaType, inline });
  }
  return links;
});

type RenditionRow = typeof documentRendition.$inferSelect;

/** A rendition stored beside the original, or `null` for the original itself. */
const derivedOf = (rendition: Rendition | null | undefined): DerivedRendition | null =>
  (rendition === undefined || rendition === null || rendition === 'original' ? null : rendition);

async function renditionsOf(ctx: OperationContext, versionIds: readonly Id[], name: DerivedRendition): Promise<RenditionRow[]> {
  if (versionIds.length === 0) return [];
  return ctx.tx.select().from(documentRendition)
    .where(and(eq(documentRendition.organizationId, ctx.organization.id), inArray(documentRendition.versionId, [...versionIds]), eq(documentRendition.name, name)));
}

/** The name a rendition's download carries: the version's, with the rendition and its image type. */
function renditionName(version: VersionRow, rendition: RenditionRow): string {
  const base = version.fileName.replace(/\.[A-Za-z0-9]+$/, '');
  const extension = UPLOAD_TYPES[rendition.mediaType as UploadType];
  return `${base}-${rendition.name}.${extension}`;
}

/** The images made from a version, keyed by rendition. */
export type RenditionFiles = Partial<Record<DerivedRendition, DocumentFile>>;

/** Refuses a rendition that is not an accepted image, before the version's own file is stored. */
function checkRenditions(renditions: RenditionFiles | null | undefined): void {
  for (const name of DERIVED_RENDITIONS) {
    const file = renditions?.[name];
    if (file) checkRendition(file);
  }
}

/** Stores the renditions given with a new version, beside it; the version row exists. */
async function storeRenditions(ctx: CommandContext, input: { documentId: Id; versionId: Id; renditions: RenditionFiles | null | undefined }): Promise<void> {
  for (const name of DERIVED_RENDITIONS) {
    const file = input.renditions?.[name];
    if (!file) continue;
    const stored = await storeRendition(ctx, { documentId: input.documentId, versionId: input.versionId, name, file });
    await ctx.tx.insert(documentRendition).values({
      id: newId(),
      organizationId: ctx.organization.id,
      documentId: input.documentId,
      versionId: input.versionId,
      name,
      storageKey: stored.storageKey,
      sha256: stored.sha256,
      mediaType: stored.mediaType,
      sizeBytes: stored.sizeBytes,
    });
  }
}

// ---------------------------------------------------------------------------------------------
// Whom a Document is about

export interface Anchors {
  readonly personId: Id | null;
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id;
}

/**
 * The Person, relationship and Legal Entity a Document or request is about. A relationship gives
 * the other two (a different Person or Legal Entity given with it is refused); without one, the
 * Legal Entity is required.
 */
export async function resolveAnchors(ctx: OperationContext, input: { personId?: Id | null; relationshipId?: Id | null; legalEntityId?: Id | null }): Promise<Anchors> {
  if (input.relationshipId) {
    const facts = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
    if (!facts) throw refuse('invalid_input', 'unknown_relationship', ['relationshipId']);
    if (input.personId && input.personId !== facts.personId) throw refuse('invalid_input', 'relationship_of_another_person', ['personId']);
    if (input.legalEntityId && input.legalEntityId !== facts.legalEntityId) throw refuse('invalid_input', 'relationship_of_another_entity', ['legalEntityId']);
    return { personId: facts.personId, relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId };
  }
  if (!input.legalEntityId) throw refuse('invalid_input', 'legal_entity_required', ['legalEntityId']);
  return { personId: input.personId ?? null, relationshipId: null, legalEntityId: input.legalEntityId };
}

/** Refuses a type that is not an item of the document-type Catalog usable for the Legal Entity today. */
export async function checkType(ctx: OperationContext, input: { type: string; legalEntityId: Id }): Promise<void> {
  await resolveCatalogItem(ctx, { kind: documentType.key, code: input.type, on: readingDate(ctx), legalEntityId: input.legalEntityId });
}

export async function authorizeManage(ctx: OperationContext, anchors: Anchors, dataClass: DataClass): Promise<void> {
  await authorize(ctx, {
    capability: MANAGE,
    subject: { personId: anchors.personId, relationshipId: anchors.relationshipId, legalEntityId: anchors.legalEntityId },
    classes: [dataClass],
  });
}

const auditSubject = (row: Pick<DocumentRow, 'id' | 'legalEntityId' | 'personId' | 'employmentRelationshipId'>) => ({
  kind: documentKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  ...(row.personId ? { personId: row.personId } : {}),
  ...(row.employmentRelationshipId ? { employmentRelationshipId: row.employmentRelationshipId } : {}),
});

/**
 * The audit event of a new Document with its first version: `storeDocument`'s, or
 * `submitOwnDocument`'s when its Person stored it. For the commands and the demo seed, which
 * writes through `createDocument` (it holds no Grant to pass the access check with).
 */
export async function auditStored(ctx: CommandContext, created: { document: DocumentRow; version: VersionRow }, options: { byOwner?: boolean } = {}): Promise<void> {
  await recordAuditEvent(ctx, {
    action: options.byOwner ? 'documents.document.submitted_by_owner' : 'documents.document.stored',
    subject: auditSubject(created.document),
    changes: [
      { table: document, id: created.document.id, fields: [{ column: document.typeCode, to: created.document.typeCode }, { column: document.dataClass, to: created.document.dataClass }, document.title] },
      { table: documentVersion, id: created.version.id, fields: [{ column: documentVersion.state, to: created.version.state }, { column: documentVersion.sha256, to: created.version.sha256 }] },
    ],
  });
}

/** The audit event of a version added to a Document (`storeVersion`; the demo seed, through `addVersion`). */
export async function auditVersionAdded(ctx: CommandContext, added: { document: DocumentRow; version: VersionRow }, reason: string | null): Promise<void> {
  await recordAuditEvent(ctx, {
    action: added.version.supersedesId ? 'documents.version.superseded' : 'documents.version.stored',
    subject: auditSubject(added.document),
    ...(reason ? { reason } : {}),
    changes: [
      { table: documentVersion, id: added.version.id, fields: [{ column: documentVersion.number, to: added.version.number }, { column: documentVersion.state, to: added.version.state }, { column: documentVersion.sha256, to: added.version.sha256 }] },
    ],
  });
}

// ---------------------------------------------------------------------------------------------
// Writing (inside commands)

export async function lockDocument(ctx: CommandContext, id: Id): Promise<DocumentRow> {
  const [row] = await ctx.tx.select().from(document)
    .where(and(eq(document.organizationId, ctx.organization.id), eq(document.id, id)))
    .for('update');
  if (!row) throw notFound('document');
  return row;
}

async function bumpDocument(ctx: CommandContext, row: DocumentRow, set: Partial<typeof document.$inferInsert>): Promise<DocumentRow> {
  const [updated] = await ctx.tx.update(document)
    .set({ ...set, version: sql`${document.version} + 1` })
    .where(eq(document.id, row.id))
    .returning();
  return updated!;
}

/**
 * Makes a draft Evidence: its hash chained, its row immutable from now on, the version in force.
 * Pending Acceptance Requests for the Document's other versions are superseded: an Acceptance never
 * carries over to a version the Person was not shown.
 */
async function issue(ctx: CommandContext, row: DocumentRow, version: VersionRow): Promise<{ document: DocumentRow; version: VersionRow }> {
  const reviewed = review(version);
  if ('refused' in reviewed) throw refuse('domain_rule_violated', reviewed.refused, ['versionId']);
  const clinical = issuable(row.clinicalReview);
  if (clinical) throw refuse('domain_rule_violated', clinical.refused, ['versionId']);
  const { sequence } = await appendEvidence(ctx, { source: 'documents.version', id: version.id, contentHash: version.sha256 });
  const [issued] = await ctx.tx.update(documentVersion)
    .set({ state: 'issued', issuedAt: ctx.clock.now(), issuedBy: actorId(ctx), evidenceSequence: sequence })
    .where(eq(documentVersion.id, version.id))
    .returning();
  const updated = await bumpDocument(ctx, row, { state: 'issued', currentVersionId: version.id });
  await ctx.tx.update(acceptanceRequest)
    .set({ state: 'superseded', closedAt: ctx.clock.now(), version: sql`${acceptanceRequest.version} + 1` })
    .where(and(
      eq(acceptanceRequest.organizationId, ctx.organization.id),
      eq(acceptanceRequest.documentId, row.id),
      ne(acceptanceRequest.versionId, version.id),
      eq(acceptanceRequest.state, 'pending'),
    ));
  return { document: updated, version: issued! };
}

export interface NewDocument {
  readonly type: string;
  readonly anchors: Anchors;
  readonly subject?: DocumentSubject | null;
  readonly dataClass: DataClass;
  readonly retentionRule?: string | null;
  readonly expiresOn?: LocalDate | null;
  readonly title?: string | null;
  readonly file: DocumentFile;
  readonly issue: boolean;
  readonly maxBytes?: number | undefined;
  /** Its uploader is never served the file. */
  readonly writeOnly?: boolean;
  /** Stored by the person it is about: an occupational-health file then waits for a clinical review. */
  readonly byOwner?: boolean;
  /** Images made from the file, stored with its first version. */
  readonly renditions?: RenditionFiles | null;
  readonly id?: Id;
}

// ---------------------------------------------------------------------------------------------
// Upload guards

/**
 * A rule another module applies to every file stored as a Document (the people area refuses a
 * document type the Country Pack forbids, and one that needs a justification without one). It
 * throws the module's own typed error to refuse; it never reads the bytes. It may name the
 * retention rule of the type (the people area's Document Type Policy), used when the caller gave
 * none.
 */
export interface UploadGuard {
  /** `<module>.<name>`. */
  readonly id: string;
  check(ctx: OperationContext, input: { readonly type: string; readonly anchors: Anchors }): Promise<UploadRules | null>;
}

/** What an upload guard says about a Document it lets through. */
export interface UploadRules {
  readonly retentionRule?: string | null;
}

const uploadGuards = new Map<string, UploadGuard>();

/** Registers an upload guard, from the owning module's composition file; returns its unregistration, for tests. */
export function registerUploadGuard(guard: UploadGuard): () => void {
  uploadGuards.set(guard.id, guard);
  return () => {
    if (uploadGuards.get(guard.id) === guard) uploadGuards.delete(guard.id);
  };
}

async function guardUpload(ctx: OperationContext, input: { type: string; anchors: Anchors }): Promise<{ retentionRule: string | null }> {
  let retentionRule: string | null = null;
  for (const guard of uploadGuards.values()) {
    const rules = await guard.check(ctx, input);
    retentionRule = retentionRule ?? (rules?.retentionRule?.trim() || null);
  }
  return { retentionRule };
}

/** Creates a Document and its first version; the caller has authorised the write and records the audit event. */
export async function createDocument(ctx: CommandContext, input: NewDocument): Promise<{ document: DocumentRow; version: VersionRow }> {
  const mismatch = typeClassRefusal(input.type, input.dataClass);
  if (mismatch) throw refuse('invalid_input', mismatch, ['dataClass'], { type: input.type });
  const rules = await guardUpload(ctx, { type: input.type, anchors: input.anchors });
  checkRenditions(input.renditions);
  const subject = input.subject ? { kind: subjectKinds.parse(input.subject.kind), id: input.subject.id } : null;
  const id = input.id ?? newId();
  const versionId = newId();
  const stored = await storeBytes(ctx, { documentId: id, versionId, file: input.file, maxBytes: input.maxBytes });
  const [row] = await ctx.tx.insert(document).values({
    id,
    organizationId: ctx.organization.id,
    typeCode: input.type,
    personId: input.anchors.personId,
    employmentRelationshipId: input.anchors.relationshipId,
    legalEntityId: input.anchors.legalEntityId,
    subjectKind: subject?.kind ?? null,
    subjectId: subject?.id ?? null,
    title: input.title?.trim() || null,
    dataClass: input.dataClass,
    retentionRule: input.retentionRule?.trim() || rules.retentionRule || DEFAULT_RETENTION_RULE,
    expiresOn: input.expiresOn ?? null,
    state: 'draft',
    versionCount: 1,
    createdBy: actorId(ctx),
    clinicalReview: reviewAfterUpload({ dataClass: input.dataClass, clinicalReview: null }, { byOwner: input.byOwner ?? false }),
  }).returning();
  const [version] = await ctx.tx.insert(documentVersion).values({
    id: versionId,
    organizationId: ctx.organization.id,
    documentId: id,
    number: 1,
    state: 'draft',
    origin: stored.origin,
    storageKey: stored.storageKey,
    sha256: stored.sha256,
    mediaType: stored.mediaType,
    sizeBytes: stored.sizeBytes,
    fileName: stored.fileName,
    storedBy: actorId(ctx),
    writeOnly: input.writeOnly ?? false,
  }).returning();
  await storeRenditions(ctx, { documentId: id, versionId, renditions: input.renditions });
  if (!input.issue) return { document: row!, version: version! };
  return issue(ctx, row!, version!);
}

/** Adds a version to a locked Document under the lifecycle rules; the caller authorised it and records the audit event. */
export async function addVersion(
  ctx: CommandContext,
  row: DocumentRow,
  input: { file: DocumentFile; reason: string | null; expiresOn?: LocalDate | null; issue: boolean; writeOnly?: boolean; byOwner?: boolean; renditions?: RenditionFiles | null },
): Promise<{ document: DocumentRow; version: VersionRow }> {
  const [draft] = await ctx.tx.select({ id: documentVersion.id }).from(documentVersion)
    .where(and(eq(documentVersion.organizationId, ctx.organization.id), eq(documentVersion.documentId, row.id), eq(documentVersion.state, 'draft')));
  await guardUpload(ctx, { type: row.typeCode, anchors: anchorsOf(row) });
  const decision = newVersion({ state: row.state, hasDraft: draft !== undefined }, { reason: input.reason });
  if ('refused' in decision) throw refuse(decision.refused === 'draft_pending' ? 'domain_rule_violated' : 'invalid_input', decision.refused, ['reason']);
  checkRenditions(input.renditions);
  const versionId = newId();
  const stored = await storeBytes(ctx, { documentId: row.id, versionId, file: input.file });
  const number = row.versionCount + 1;
  const [version] = await ctx.tx.insert(documentVersion).values({
    id: versionId,
    organizationId: ctx.organization.id,
    documentId: row.id,
    number,
    state: 'draft',
    origin: stored.origin,
    storageKey: stored.storageKey,
    sha256: stored.sha256,
    mediaType: stored.mediaType,
    sizeBytes: stored.sizeBytes,
    fileName: stored.fileName,
    supersedesId: decision.supersedes ? row.currentVersionId : null,
    reason: input.reason,
    storedBy: actorId(ctx),
    writeOnly: input.writeOnly ?? false,
  }).returning();
  await storeRenditions(ctx, { documentId: row.id, versionId, renditions: input.renditions });
  const clinicalReview = reviewAfterUpload(row, { byOwner: input.byOwner ?? false });
  const updated = await bumpDocument(ctx, row, {
    versionCount: number,
    ...(input.expiresOn === undefined ? {} : { expiresOn: input.expiresOn }),
    ...(clinicalReview === row.clinicalReview ? {} : { clinicalReview, clinicalReviewedBy: null, clinicalReviewedAt: null }),
  });
  if (!input.issue) return { document: updated, version: version! };
  return issue(ctx, updated, version!);
}

async function findVersion(ctx: CommandContext, row: DocumentRow, versionId: Id): Promise<VersionRow> {
  const [version] = await ctx.tx.select().from(documentVersion)
    .where(and(eq(documentVersion.organizationId, ctx.organization.id), eq(documentVersion.id, versionId), eq(documentVersion.documentId, row.id)));
  if (!version) throw notFound('document_version');
  return version;
}

const anchorsOf = (row: DocumentRow): Anchors => ({ personId: row.personId, relationshipId: row.employmentRelationshipId, legalEntityId: row.legalEntityId });

const reasonOf = (text: string | null | undefined) => text?.trim() || null;

// ---------------------------------------------------------------------------------------------
// Commands

export interface StoreDocumentInput {
  /** A code of the document-type Catalog. */
  readonly type: string;
  readonly personId?: Id | null;
  readonly relationshipId?: Id | null;
  readonly legalEntityId?: Id | null;
  /** Another record it belongs to (a registered subject kind), when it is not just the Person's. */
  readonly subject?: DocumentSubject | null;
  readonly dataClass: DataClass;
  /** Default `labour.records`. */
  readonly retentionRule?: string | null;
  readonly expiresOn?: LocalDate | null;
  readonly title?: string | null;
  readonly file: DocumentFile;
  /** Default `true`: the first version is issued at once. `false` leaves it a draft. */
  readonly issue?: boolean;
  /** Default `false`. `true`: the uploader is told the file was sent and is never served it. */
  readonly writeOnly?: boolean;
  /** Images made from the file (`display`, `thumb`), stored with the version; images only. */
  readonly renditions?: RenditionFiles | null;
  /** For deterministic demo data; otherwise a new id is made. */
  readonly id?: Id;
}

/** Stores a new Document with its first version, under `huvela.documents.manage` for its class. */
export const storeDocument = defineCommand('documents.store', async (ctx, input: StoreDocumentInput): Promise<DocumentView> => {
  const anchors = await resolveAnchors(ctx, input);
  await checkType(ctx, { type: input.type, legalEntityId: anchors.legalEntityId });
  await authorizeManage(ctx, anchors, input.dataClass);
  const created = await createDocument(ctx, { ...input, anchors, issue: input.issue ?? true });
  await auditStored(ctx, created);
  const [view] = await viewsOf(ctx, [created.document]);
  return view!;
});

/**
 * Stores a new Document with its first version for a module that authorized the write in its own
 * command and acts for the Organization (a review's Result Document, released by a Reviewing Manager
 * who holds no `huvela.documents.manage`), as `generateDocumentFor` does for templates. The type, the
 * anchors and the audit event are checked and written as by `storeDocument`.
 */
export async function storeDocumentFor(ctx: CommandContext, input: StoreDocumentInput, options?: { readonly maxBytes: number }): Promise<DocumentView> {
  const anchors = await resolveAnchors(ctx, input);
  await checkType(ctx, { type: input.type, legalEntityId: anchors.legalEntityId });
  const created = await createDocument(ctx, { ...input, anchors, issue: input.issue ?? true, maxBytes: options?.maxBytes });
  await auditStored(ctx, created);
  const [view] = await viewsOf(ctx, [created.document]);
  return view!;
}

export interface StoreVersionInput {
  readonly documentId: Id;
  readonly file: DocumentFile;
  /** Why it supersedes the issued version; required once a version was issued, refused before. */
  readonly reason?: string | null;
  /** A new expiry for the Document; omitted keeps it, `null` clears it. */
  readonly expiresOn?: LocalDate | null;
  /** Default `true`. */
  readonly issue?: boolean;
  /** Default `false`. `true`: the uploader is told the file was sent and is never served it. */
  readonly writeOnly?: boolean;
  /** Images made from the file (`display`, `thumb`), stored with the version; images only. */
  readonly renditions?: RenditionFiles | null;
}

/** Adds a version to a Document (send the version last read); after the first issue it supersedes the issued one. */
export const storeVersion = defineCommand('documents.storeVersion', async (ctx, input: StoreVersionInput): Promise<DocumentView> => {
  const row = await lockDocument(ctx, input.documentId);
  await authorizeManage(ctx, anchorsOf(row), row.dataClass);
  ctx.expectVersion(row.version);
  const reason = reasonOf(input.reason);
  const added = await addVersion(ctx, row, {
    file: input.file,
    reason,
    ...(input.expiresOn === undefined ? {} : { expiresOn: input.expiresOn }),
    issue: input.issue ?? true,
    writeOnly: input.writeOnly ?? false,
    renditions: input.renditions ?? null,
  });
  await auditVersionAdded(ctx, added, reason);
  const [view] = await viewsOf(ctx, [added.document]);
  return view!;
});

export interface ReviewInput {
  readonly documentId: Id;
  readonly versionId: Id;
}

/** Issues a draft version (send the Document's version last read): it becomes Evidence and the version in force. */
export const issueVersion = defineCommand('documents.issueVersion', async (ctx, input: ReviewInput): Promise<DocumentView> => {
  const row = await lockDocument(ctx, input.documentId);
  await authorizeManage(ctx, anchorsOf(row), row.dataClass);
  ctx.expectVersion(row.version);
  const issued = await issue(ctx, row, await findVersion(ctx, row, input.versionId));
  await afterVersionReviewed(ctx, issued.version.id, { issued: true });
  await recordAuditEvent(ctx, {
    action: 'documents.version.issued',
    subject: auditSubject(row),
    changes: [{ table: documentVersion, id: issued.version.id, fields: [{ column: documentVersion.state, from: 'draft', to: 'issued' }] }],
  });
  const [view] = await viewsOf(ctx, [issued.document]);
  return view!;
});

/** Rejects a draft version with a reason (send the Document's version last read); a request it was submitted for opens again. */
export const rejectVersion = defineCommand('documents.rejectVersion', async (ctx, input: ReviewInput & { reason: string }): Promise<DocumentView> => {
  const row = await lockDocument(ctx, input.documentId);
  await authorizeManage(ctx, anchorsOf(row), row.dataClass);
  ctx.expectVersion(row.version);
  const reason = reasonOf(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const version = await findVersion(ctx, row, input.versionId);
  const reviewed = review(version);
  if ('refused' in reviewed) throw refuse('domain_rule_violated', reviewed.refused, ['versionId']);
  await ctx.tx.update(documentVersion)
    .set({ state: 'rejected', rejectedAt: ctx.clock.now(), rejectedBy: actorId(ctx), rejectionReason: reason })
    .where(eq(documentVersion.id, version.id));
  const updated = await bumpDocument(ctx, row, { clinicalReview: reviewAfterRejection(row.clinicalReview) });
  await afterVersionReviewed(ctx, version.id, { issued: false });
  await recordAuditEvent(ctx, {
    action: 'documents.version.rejected',
    subject: auditSubject(row),
    changes: [{ table: documentVersion, id: version.id, fields: [{ column: documentVersion.state, from: 'draft', to: 'rejected' }, documentVersion.rejectionReason] }],
  });
  const [view] = await viewsOf(ctx, [updated]);
  return view!;
});

/**
 * A request the version was submitted for follows its review: issued fulfils it, rejected opens it
 * again for another upload.
 */
async function afterVersionReviewed(ctx: CommandContext, versionId: Id, input: { issued: boolean }): Promise<void> {
  const requests = await ctx.tx.select().from(documentRequest)
    .where(and(eq(documentRequest.organizationId, ctx.organization.id), eq(documentRequest.versionId, versionId)))
    .for('update');
  for (const request of requests) {
    const state = afterReview(request, input);
    if (state === request.state) continue;
    await ctx.tx.update(documentRequest)
      .set({ state, closedAt: state === 'fulfilled' ? ctx.clock.now() : null, version: sql`${documentRequest.version} + 1` })
      .where(eq(documentRequest.id, request.id));
  }
}

/**
 * The Documents of some Persons as plain facts, without the access projection or the access log:
 * for a module that decided access for its own subject (the people area's document requirements
 * and completeness, which show a status per requirement and never a Document's content).
 */
export async function documentFacts(ctx: OperationContext, input: { personIds: readonly Id[]; types?: readonly string[] }): Promise<DocumentView[]> {
  if (input.personIds.length === 0 || input.types?.length === 0) return [];
  const rows = await ctx.tx.select().from(document)
    .where(and(
      eq(document.organizationId, ctx.organization.id),
      inArray(document.personId, [...new Set(input.personIds)]),
      input.types ? inArray(document.typeCode, [...input.types]) : undefined,
    ))
    .orderBy(desc(document.createdAt));
  return viewsOf(ctx, rows);
}

/** For the privacy module's export: every Document about a Person, with its versions (no storage keys). */
export async function documentsAbout(ctx: OperationContext, personId: Id): Promise<DocumentDetail[]> {
  const rows = await ctx.tx.select().from(document)
    .where(and(eq(document.organizationId, ctx.organization.id), eq(document.personId, personId)))
    .orderBy(asc(document.createdAt));
  const versions = await versionsOf(ctx, rows.map(row => row.id));
  return rows.map(row => ({
    ...documentView(ctx, row, versions),
    versions: versions.filter(version => version.documentId === row.id).map(versionView),
    personName: null,
  }));
}
