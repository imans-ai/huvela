/**
 * Acceptance (ADR 0011, ADR 0007): asking a Person to acknowledge, agree to or sign one issued
 * Document Version, and the Evidence that they did.
 *
 * - `requestAcceptance` (under `huvela.documents.manage` for the Document's class and the Person)
 *   asks one Person to accept the version in force at a level. The level is the highest of the one
 *   asked and the Country Pack's minimum for the type. A level only a Signature Provider collects,
 *   with none registered, is a typed `unsupported` and nothing is recorded. The Person gets the
 *   mandatory Notification `documents.acceptance_requested`.
 * - `acceptDocument` is the only way to accept, and only the Person asked can: the actor must be a
 *   signed-in Host User linked to that Person, the version must still be the one in force, the hash
 *   the screen showed must be the stored one, and the person must confirm the statement. The
 *   Acceptance keeps the version, the content hash, the exact statement and agreed value, the UTC
 *   instant, the locale, the authentication method, the Host User, a hash of the address and the
 *   user agent; its canonical record is hashed and appended to the Evidence Chain, and the row is
 *   immutable. There is no input naming the Person: nobody accepts for another.
 * - `withdrawAcceptanceRequest` closes a pending request (under `manage`).
 * - When a newer version of the Document is issued, pending requests for older versions become
 *   `superseded` (`documents.ts`); an earlier Acceptance never counts for the new version.
 * - Reads: `myAcceptances` (the viewer's pending and accepted requests), `pendingAcceptances` and
 *   `pendingAcceptanceCount` (the Inbox's source), `acceptanceToShow` (the text, statement and hash
 *   the dialog shows), `acceptanceStatus` (what a Task or an approval waiting on it reads), and
 *   `acceptanceEvidence` (the full record, for the Person or a reader of the Document's class).
 */
import { createHash } from 'node:crypto';
import type { PermissionCode } from '@imans/app-kit';
import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { type DataClass, linkedPersonOf, readWithAccess } from '../access';
import { appendEvidence, recordAuditEvent } from '../audit';
import { capability, portFor } from '../country';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery, isDemoLoad } from '../http';
import { type Id, newId, subjectKinds } from '../ids';
import { emit } from '../notifications';
import { publish } from '../outbox';
import { getLegalEntity } from '../structure';
import {
  type AcceptanceLevel, type AcceptanceRecord, type AcceptanceRefusal, type AcceptanceRequestState, type AuthenticationMethod, type StatementLocale,
  BUILT_IN_LEVELS, acceptable, boundedUserAgent, canonicalAcceptance, requiredLevel, statementFor, statementLocale,
} from './domain/acceptance';
import { type Anchors, actorId, authorizeManage, lockDocument, notFound, readingDate } from './documents';
import { acceptanceRecorded } from './events';
import { SELF, VIEW, acceptanceKind, acceptanceRequestKind, acceptanceRequestedType } from './kinds';
import { acceptanceLevelsPort } from './ports';
import { acceptance, acceptanceRequest, document, documentVersion } from './schema';
import { providerFor } from './signatures';
import { type ReadLink, linkTo } from './storage';

type RequestRow = typeof acceptanceRequest.$inferSelect;
type AcceptanceRow = typeof acceptance.$inferSelect;
type DocumentRow = typeof document.$inferSelect;
type VersionRow = typeof documentVersion.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Views

/** What the Person accepted, as the request shows it. */
export interface AcceptanceSummary {
  readonly id: Id;
  readonly acceptedAt: string;
  readonly level: AcceptanceLevel;
  readonly contentHash: string;
  readonly statement: string;
  readonly locale: string;
  readonly evidenceSequence: number;
  /** How it was given: signed in, through a provider, recorded on the Person's behalf from a signed copy, or with the Worker PIN at a kiosk. */
  readonly authenticationMethod: AuthenticationMethod;
  /** The kiosk it was given at (`kiosk_pin`), else `null`. */
  readonly deviceId: Id | null;
}

export interface AcceptanceRequestView {
  readonly id: Id;
  readonly documentId: Id;
  readonly versionId: Id;
  /** The number of the version asked for, as the receipt shows it. */
  readonly versionNumber: number;
  /** The Document's title, else `null` (the screen names it by its type). */
  readonly title: string | null;
  readonly type: string;
  readonly personId: Id;
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id;
  readonly level: AcceptanceLevel;
  readonly state: AcceptanceRequestState;
  readonly agreedValue: string | null;
  readonly policyId: Id | null;
  readonly subject: { readonly kind: string; readonly id: Id } | null;
  /** SHA-256 of the bytes the Person is shown. */
  readonly contentHash: string;
  readonly createdAt: string;
  readonly closedAt: string | null;
  readonly acceptance: AcceptanceSummary | null;
  readonly version: number;
}

function summary(row: AcceptanceRow): AcceptanceSummary {
  return {
    id: row.id,
    acceptedAt: row.acceptedAt,
    level: row.level,
    contentHash: row.contentHash,
    statement: row.statement,
    locale: row.locale,
    evidenceSequence: row.evidenceSequence,
    authenticationMethod: row.authenticationMethod,
    deviceId: row.deviceId,
  };
}

/** Views of requests, with their Document's title and type and the Acceptance of each accepted one. */
export async function requestViews(ctx: OperationContext, rows: readonly RequestRow[]): Promise<AcceptanceRequestView[]> {
  if (rows.length === 0) return [];
  const organizationId = ctx.organization.id;
  const documents = await ctx.tx.select({ id: document.id, title: document.title, typeCode: document.typeCode }).from(document)
    .where(and(eq(document.organizationId, organizationId), inArray(document.id, [...new Set(rows.map(row => row.documentId))])));
  const accepted = await ctx.tx.select().from(acceptance)
    .where(and(eq(acceptance.organizationId, organizationId), inArray(acceptance.requestId, rows.map(row => row.id))));
  const numbers = await ctx.tx.select({ id: documentVersion.id, number: documentVersion.number }).from(documentVersion)
    .where(and(eq(documentVersion.organizationId, organizationId), inArray(documentVersion.id, [...new Set(rows.map(row => row.versionId))])));
  return rows.map((row) => {
    const owner = documents.find(item => item.id === row.documentId);
    const evidence = accepted.find(item => item.requestId === row.id);
    return {
      id: row.id,
      documentId: row.documentId,
      versionId: row.versionId,
      versionNumber: numbers.find(item => item.id === row.versionId)?.number ?? 0,
      title: owner?.title ?? null,
      type: owner?.typeCode ?? '',
      personId: row.personId,
      relationshipId: row.employmentRelationshipId,
      legalEntityId: row.legalEntityId,
      level: row.level,
      state: row.state,
      agreedValue: row.agreedValue,
      policyId: row.policyId,
      subject: row.subjectKind && row.subjectId ? { kind: row.subjectKind, id: row.subjectId } : null,
      contentHash: row.contentHash,
      createdAt: row.createdAt,
      closedAt: row.closedAt,
      acceptance: evidence ? summary(evidence) : null,
      version: row.version,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Errors

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access', rule: AcceptanceRefusal | string, fields: readonly string[] = []): HuvelaError {
  return new HuvelaError(code, {
    i18nKey: `huvela.acceptance.errors.${rule}`,
    message: `documents: ${rule}`,
    details: { rule: `documents.${rule}`, fields },
  });
}

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

// ---------------------------------------------------------------------------------------------
// The level a document needs

/**
 * The level a request needs: the one asked for, raised to the minimum the Legal Entity's Country
 * Pack sets for the document type (a pack without the port raises nothing).
 */
export async function levelFor(ctx: OperationContext, input: { typeCode: string; legalEntityId: Id; declared?: AcceptanceLevel | null }): Promise<AcceptanceLevel> {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const on = readingDate(ctx);
  const minimum = capability(entity, acceptanceLevelsPort, on).level === 'unsupported'
    ? null
    : portFor(entity, acceptanceLevelsPort, on).minimumFor(input.typeCode)?.level ?? null;
  return requiredLevel({ declared: input.declared ?? null, packMinimum: minimum });
}

// ---------------------------------------------------------------------------------------------
// Asking

export const auditSubject = (row: Pick<RequestRow, 'id' | 'personId' | 'legalEntityId' | 'employmentRelationshipId'>) => ({
  kind: acceptanceRequestKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  personId: row.personId,
  ...(row.employmentRelationshipId ? { employmentRelationshipId: row.employmentRelationshipId } : {}),
});

/** The audit event of an opened Acceptance Request (`requestAcceptance`; the demo seed, through `openAcceptanceRequest`). */
export async function auditRequested(ctx: CommandContext, row: RequestRow): Promise<void> {
  await recordAuditEvent(ctx, {
    action: 'documents.acceptance.requested',
    subject: auditSubject(row),
    changes: [{ table: acceptanceRequest, id: row.id, fields: [{ column: acceptanceRequest.level, to: row.level }, { column: acceptanceRequest.versionId, to: row.versionId }] }],
  });
}

/**
 * The audit event of an Acceptance the Person gave, alone (`acceptDocument`) or in a ceremony
 * (`acceptBundle`, naming the bundle); the demo seed records it after `recordAcceptance`. `row` is
 * the request as it was while pending.
 */
export async function auditAccepted(ctx: CommandContext, row: RequestRow, acceptanceId: Id, options: { bundled?: boolean; atKiosk?: boolean } = {}): Promise<void> {
  await recordAuditEvent(ctx, {
    action: 'documents.acceptance.recorded',
    subject: { kind: acceptanceKind, id: acceptanceId, legalEntityId: row.legalEntityId, personId: row.personId, ...(row.employmentRelationshipId ? { employmentRelationshipId: row.employmentRelationshipId } : {}) },
    changes: [
      { table: acceptance, id: acceptanceId, fields: [{ column: acceptance.level, to: row.level }, { column: acceptance.contentHash, to: row.contentHash }, acceptance.statement, ...(options.bundled ? [acceptance.bundleId] : []), ...(options.atKiosk ? [acceptance.deviceId] : [])] },
      { table: acceptanceRequest, id: row.id, fields: [{ column: acceptanceRequest.state, from: 'pending', to: 'accepted' }] },
    ],
  });
}

/** Models a fictitious signed-in participant during the development demo load. */
export async function seedAcceptedRequest(ctx: CommandContext, input: { requestId: Id }): Promise<Id> {
  if (!isDemoLoad(ctx.operation)) throw new Error('Only the demo load can seed an Acceptance');
  const row = await lockRequest(ctx, input.requestId);
  const done = await recordAcceptance(ctx, row, { hostUserId: `demo-seed:${row.personId}`, locale: 'pt-br' });
  await auditAccepted(ctx, row, done.id);
  return done.id;
}

export interface NewAcceptanceRequest {
  readonly document: DocumentRow;
  readonly person: Anchors & { readonly personId: Id };
  /** The level asked for; the pack may raise it. Default: an acknowledgement. */
  readonly level?: AcceptanceLevel | null;
  readonly agreedValue?: string | null;
  readonly policyId?: Id | null;
  readonly subject?: { readonly kind: string; readonly id: Id } | null;
  readonly id?: Id;
}

/** The issued version in force of a Document, or a typed refusal when it has none. */
async function versionInForce(ctx: OperationContext, row: DocumentRow): Promise<VersionRow> {
  if (row.currentVersionId === null) throw refuse('domain_rule_violated', 'version_not_issued', ['documentId']);
  const [version] = await ctx.tx.select().from(documentVersion)
    .where(and(eq(documentVersion.organizationId, ctx.organization.id), eq(documentVersion.id, row.currentVersionId)));
  if (!version) throw notFound('document_version');
  return version;
}

/**
 * Asks one Person to accept the version in force of a Document, and tells them. A pending request
 * of the same Person for the same version is returned instead of a second one. The caller has
 * authorised it and records the audit event.
 */
export async function openAcceptanceRequest(ctx: CommandContext, input: NewAcceptanceRequest): Promise<{ row: RequestRow; created: boolean }> {
  const version = await versionInForce(ctx, input.document);
  const [existing] = await ctx.tx.select().from(acceptanceRequest)
    .where(and(
      eq(acceptanceRequest.organizationId, ctx.organization.id),
      eq(acceptanceRequest.versionId, version.id),
      eq(acceptanceRequest.personId, input.person.personId),
      eq(acceptanceRequest.state, 'pending'),
    ));
  if (existing) return { row: existing, created: false };
  const level = await levelFor(ctx, { typeCode: input.document.typeCode, legalEntityId: input.document.legalEntityId, declared: input.level ?? null });
  // A level only a provider collects needs one before anything is written.
  const provider = BUILT_IN_LEVELS.includes(level) ? null : providerFor(level);
  const subject = input.subject ? { kind: subjectKinds.parse(input.subject.kind), id: input.subject.id } : null;
  const id = input.id ?? newId();
  const [row] = await ctx.tx.insert(acceptanceRequest).values({
    id,
    organizationId: ctx.organization.id,
    documentId: input.document.id,
    versionId: version.id,
    personId: input.person.personId,
    employmentRelationshipId: input.person.relationshipId,
    legalEntityId: input.person.legalEntityId,
    dataClass: input.document.dataClass,
    level,
    contentHash: version.sha256,
    agreedValue: input.agreedValue?.trim() || null,
    policyId: input.policyId ?? null,
    subjectKind: subject?.kind ?? null,
    subjectId: subject?.id ?? null,
    state: 'pending',
    requestedBy: actorId(ctx),
  }).returning();
  let created = row!;
  if (provider) {
    const started = await provider.start(ctx, {
      requestId: id,
      documentId: input.document.id,
      versionId: version.id,
      personId: input.person.personId,
      level,
      contentHash: version.sha256,
      fileName: version.fileName,
      mediaType: version.mediaType,
    });
    const [updated] = await ctx.tx.update(acceptanceRequest)
      .set({ providerKey: provider.key, providerReference: started.reference })
      .where(eq(acceptanceRequest.id, id))
      .returning();
    created = updated!;
  }
  await emit(ctx, {
    type: acceptanceRequestedType,
    recipients: [{ personId: input.person.personId }],
    subject: { kind: acceptanceRequestKind, id, personId: input.person.personId, relationshipId: input.person.relationshipId, legalEntityId: input.person.legalEntityId },
    params: { level },
    key: `documents.acceptance_requested:${id}`,
  });
  return { row: created, created: true };
}

export interface RequestAcceptanceInput {
  readonly documentId: Id;
  readonly personId: Id;
  /** The relationship it is about, when it is about one. */
  readonly relationshipId?: Id | null;
  /** The level asked for; the Country Pack may raise it. Default: an acknowledgement. */
  readonly level?: AcceptanceLevel | null;
  /** What the Person agrees to, when the agreement carries a value (a split of vacation days). */
  readonly agreedValue?: string | null;
  /** Another record waiting on it (a Task, an agreement): a registered subject kind and its id. */
  readonly subject?: { readonly kind: string; readonly id: Id } | null;
  /** For deterministic demo data; otherwise a new id is made. */
  readonly id?: Id;
}

/**
 * Asks a Person to accept the version in force of a Document, under `huvela.documents.manage` for
 * its class. A level only a Signature Provider collects, with none registered, answers a typed
 * `unsupported` and records nothing.
 */
export const requestAcceptance = defineCommand('documents.requestAcceptance', async (ctx, input: RequestAcceptanceInput): Promise<AcceptanceRequestView> => {
  const row = await lockDocument(ctx, input.documentId);
  const person = { personId: input.personId, relationshipId: input.relationshipId ?? row.employmentRelationshipId, legalEntityId: row.legalEntityId };
  if (row.personId !== null && row.personId !== input.personId) throw refuse('invalid_input', 'document_of_another_person', ['personId']);
  await authorizeManage(ctx, person, row.dataClass);
  const opened = await openAcceptanceRequest(ctx, { ...input, document: row, person });
  await auditRequested(ctx, opened.row);
  const [view] = await requestViews(ctx, [opened.row]);
  return view!;
});

/**
 * The same request, for a module that asks for the Acceptance for the Organization in its own
 * command (a Movement's amendment, when its case is approved): no `huvela.documents.manage` is
 * asked of whoever happens to run it. The same checks, Notification and audit event.
 */
export async function requestAcceptanceFor(ctx: CommandContext, input: RequestAcceptanceInput): Promise<AcceptanceRequestView> {
  const row = await lockDocument(ctx, input.documentId);
  const person = { personId: input.personId, relationshipId: input.relationshipId ?? row.employmentRelationshipId, legalEntityId: row.legalEntityId };
  if (row.personId !== null && row.personId !== input.personId) throw refuse('invalid_input', 'document_of_another_person', ['personId']);
  const opened = await openAcceptanceRequest(ctx, { ...input, document: row, person });
  await auditRequested(ctx, opened.row);
  const [view] = await requestViews(ctx, [opened.row]);
  return view!;
}

export async function lockRequest(ctx: CommandContext, id: Id): Promise<RequestRow> {
  const [row] = await ctx.tx.select().from(acceptanceRequest)
    .where(and(eq(acceptanceRequest.organizationId, ctx.organization.id), eq(acceptanceRequest.id, id)))
    .for('update');
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'acceptance_request' }, message: 'documents: no acceptance request' });
  return row;
}

/** Withdraws a pending request (send its version last read), under `huvela.documents.manage` for its class. */
export const withdrawAcceptanceRequest = defineCommand('documents.withdrawAcceptance', async (ctx, input: { requestId: Id; reason?: string | null }): Promise<AcceptanceRequestView> => {
  const row = await lockRequest(ctx, input.requestId);
  await authorizeManage(ctx, { personId: row.personId, relationshipId: row.employmentRelationshipId, legalEntityId: row.legalEntityId }, row.dataClass);
  ctx.expectVersion(row.version);
  if (row.state !== 'pending') throw refuse('domain_rule_violated', 'acceptance_closed', ['requestId']);
  const updated = await withdrawRequest(ctx, row, input.reason ?? null);
  const [view] = await requestViews(ctx, [updated]);
  return view!;
});

/**
 * Withdraws a pending request for the module that asked for it in its own command (a Movement that
 * will not be applied): no `huvela.documents.manage` is asked. A request no longer pending is left
 * as it is.
 */
export async function withdrawAcceptanceFor(ctx: CommandContext, input: { requestId: Id; reason?: string | null }): Promise<void> {
  const row = await lockRequest(ctx, input.requestId);
  if (row.state === 'pending') await withdrawRequest(ctx, row, input.reason ?? null);
}

/** Withdraws a pending request and records its audit event (`withdrawAcceptanceRequest`; the demo seed). */
export async function withdrawRequest(ctx: CommandContext, row: RequestRow, reason: string | null): Promise<RequestRow> {
  const [updated] = await ctx.tx.update(acceptanceRequest)
    .set({ state: 'withdrawn', closedAt: ctx.clock.now(), version: sql`${acceptanceRequest.version} + 1` })
    .where(eq(acceptanceRequest.id, row.id))
    .returning();
  const text = reason?.trim();
  await recordAuditEvent(ctx, {
    action: 'documents.acceptance.withdrawn',
    subject: auditSubject(row),
    ...(text ? { reason: text } : {}),
    changes: [{ table: acceptanceRequest, id: row.id, fields: [{ column: acceptanceRequest.state, from: 'pending', to: 'withdrawn' }] }],
  });
  return updated!;
}

// ---------------------------------------------------------------------------------------------
// Accepting

/** The Person the viewer is: a signed-in Host User linked to one; nobody else may accept. */
export async function acceptingPerson(ctx: OperationContext): Promise<{ personId: Id; hostUserId: string }> {
  if (ctx.actor.kind !== 'user') throw refuse('no_access', 'acceptance_requires_person');
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw refuse('no_access', 'acceptance_requires_person');
  return { personId, hostUserId: ctx.actor.userId };
}

/**
 * Writes the Evidence of an Acceptance of a pending request: the canonical record hashed into the
 * Evidence Chain, the immutable row, the request closed. The caller has checked who accepts and
 * what they were shown (`acceptDocument`; the demo seed, which has no session) and records the
 * audit event.
 */
export async function recordAcceptance(
  ctx: CommandContext,
  row: RequestRow,
  input: {
    hostUserId: string;
    locale: string | null;
    /** A ceremony that completes several requests at once. */
    bundle?: { readonly id: Id; readonly hash: string | null } | null;
    /** The paper record it comes from, when recorded on the Person's behalf. */
    onBehalfId?: Id | null;
    /** The kiosk at which the Person presented their Worker PIN. */
    deviceId?: Id | null;
  },
): Promise<{ id: Id; updated: RequestRow }> {
  const locale: StatementLocale = statementLocale(input.locale);
  const onBehalfId = input.onBehalfId ?? null;
  const deviceId = input.deviceId ?? null;
  const method: AuthenticationMethod = deviceId !== null ? 'kiosk_pin' : (onBehalfId === null ? 'host_session' : 'recorded_on_behalf');
  const bundleId = input.bundle?.id ?? null;
  const ceremonyHash = input.bundle?.hash ?? null;
  const acceptedAt = ctx.clock.now();
  const record: AcceptanceRecord = {
    organizationId: ctx.organization.id,
    requestId: row.id,
    documentId: row.documentId,
    versionId: row.versionId,
    personId: row.personId,
    level: row.level,
    contentHash: row.contentHash,
    statement: statementFor(row.level, locale, row.agreedValue),
    agreedValue: row.agreedValue,
    locale,
    acceptedAt,
    authenticationMethod: method,
    hostUserId: input.hostUserId,
    // Pseudonymised, not anonymous: salted with the Organization, an address can still be tested against it.
    // The address and browser of whoever records a paper copy are not the Person's, so none is kept.
    addressHash: ctx.origin.address && onBehalfId === null ? sha256(`huvela.acceptance.address:${ctx.organization.id}:${ctx.origin.address}`) : null,
    userAgent: onBehalfId === null ? boundedUserAgent(ctx.origin.userAgent) : null,
    bundleId,
    ceremonyHash,
    onBehalfId,
    deviceId,
  };
  const id = newId();
  const evidenceHash = sha256(canonicalAcceptance(record));
  const { sequence } = await appendEvidence(ctx, { source: 'documents.acceptance', id, contentHash: evidenceHash });
  await ctx.tx.insert(acceptance).values({
    id,
    organizationId: ctx.organization.id,
    requestId: row.id,
    documentId: row.documentId,
    versionId: row.versionId,
    personId: row.personId,
    employmentRelationshipId: row.employmentRelationshipId,
    legalEntityId: row.legalEntityId,
    dataClass: row.dataClass,
    level: row.level,
    contentHash: row.contentHash,
    statement: record.statement,
    agreedValue: row.agreedValue,
    locale,
    acceptedAt,
    authenticationMethod: method,
    hostUserId: input.hostUserId,
    addressHash: record.addressHash,
    userAgent: record.userAgent,
    evidenceHash,
    evidenceSequence: sequence,
    bundleId,
    ceremonyHash,
    onBehalfId,
    deviceId,
  });
  const [updated] = await ctx.tx.update(acceptanceRequest)
    .set({ state: 'accepted', closedAt: acceptedAt, version: sql`${acceptanceRequest.version} + 1` })
    .where(eq(acceptanceRequest.id, row.id))
    .returning();
  await publish(ctx, acceptanceRecorded, {
    subject: { kind: acceptanceKind, id },
    legalEntityId: row.legalEntityId,
    data: { acceptanceId: id, requestId: row.id, subjectKind: row.subjectKind ?? null, subjectId: row.subjectId ?? null },
  });
  return { id, updated: updated! };
}

export interface AcceptInput {
  readonly requestId: Id;
  /** The SHA-256 of the text the screen showed (from `acceptanceToShow`). */
  readonly contentHash: string;
  /** The locale the statement was shown in. */
  readonly locale?: string | null;
  /** The Person ticked the statement. */
  readonly confirmed: boolean;
}

/**
 * Records that the viewer accepted what was asked of them (send the request's version last read).
 * Only the Person asked can: anyone else, an API key or an unlinked user is refused. The version
 * must still be the one in force and the hash shown the stored one.
 */
export const acceptDocument = defineCommand('documents.accept', async (ctx, input: AcceptInput): Promise<AcceptanceRequestView> => {
  const viewer = await acceptingPerson(ctx);
  const row = await lockRequest(ctx, input.requestId);
  if (row.personId !== viewer.personId) throw refuse('no_access', 'acceptance_not_yours', ['requestId']);
  ctx.expectVersion(row.version);
  await ensureAcceptable(ctx, row, input);
  const { id, updated } = await recordAcceptance(ctx, row, { hostUserId: viewer.hostUserId, locale: input.locale ?? null });
  await auditAccepted(ctx, row, id);
  const [view] = await requestViews(ctx, [updated]);
  return view!;
});

/**
 * Refuses, with the typed reason, a request that cannot be accepted now: no longer pending, its
 * version no longer in force, other text than the screen showed, a level Huvela does not record, or
 * no confirmation (`acceptDocument`, `acceptAtKiosk`).
 */
export async function ensureAcceptable(ctx: CommandContext, row: RequestRow, input: { readonly contentHash: string; readonly confirmed: boolean }): Promise<void> {
  const owner = await lockDocument(ctx, row.documentId);
  const decision = acceptable(row, { currentVersionId: owner.currentVersionId, shownHash: input.contentHash, confirmed: input.confirmed });
  if ('refused' in decision) {
    const code = decision.refused === 'confirmation_required' || decision.refused === 'content_changed' ? 'invalid_input' : 'domain_rule_violated';
    throw refuse(code, decision.refused, decision.refused === 'confirmation_required' ? ['confirmed'] : ['requestId']);
  }
}

// ---------------------------------------------------------------------------------------------
// Reading

export interface MyAcceptances {
  /** Whether the viewer is linked to a Person; when not, both lists are empty. */
  readonly linked: boolean;
  /** What waits for the viewer, oldest first. */
  readonly pending: readonly AcceptanceRequestView[];
  /** What they accepted, newest first. */
  readonly accepted: readonly AcceptanceRequestView[];
}

async function ownRequests(ctx: OperationContext, personId: Id, states: readonly AcceptanceRequestState[]): Promise<RequestRow[]> {
  return ctx.tx.select().from(acceptanceRequest)
    .where(and(eq(acceptanceRequest.organizationId, ctx.organization.id), eq(acceptanceRequest.personId, personId), inArray(acceptanceRequest.state, [...states])))
    .orderBy(acceptanceRequest.createdAt);
}

/** The viewer's pending and accepted requests (the self rule only). */
export const myAcceptances = defineQuery('documents.myAcceptances', async (ctx, _input: Record<string, never>): Promise<MyAcceptances> => {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return { linked: false, pending: [], accepted: [] };
  const pending = await requestViews(ctx, await ownRequests(ctx, personId, ['pending']));
  const accepted = await requestViews(ctx, await ownRequests(ctx, personId, ['accepted']));
  return { linked: true, pending, accepted: accepted.reverse() };
});

/** What waits for the current person's Acceptance, oldest first: a source of the Inbox. */
export const pendingAcceptances = defineQuery('documents.pendingAcceptances', async (ctx, _input: Record<string, never>): Promise<AcceptanceRequestView[]> => {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return [];
  return requestViews(ctx, await ownRequests(ctx, personId, ['pending']));
});

/** How many requests wait for the current person's Acceptance: the Inbox badge's share. */
export const pendingAcceptanceCount = defineQuery('documents.pendingAcceptanceCount', async (ctx, _input: Record<string, never>): Promise<number> => {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return 0;
  const [row] = await ctx.tx.select({ count: sql<number>`count(*)::int` }).from(acceptanceRequest)
    .where(and(eq(acceptanceRequest.organizationId, ctx.organization.id), eq(acceptanceRequest.personId, personId), eq(acceptanceRequest.state, 'pending')));
  return row?.count ?? 0;
});

/** The text a request shows: generated HTML inline, any other file through a short-lived link. */
export type AcceptanceContent
  = | { readonly kind: 'html'; readonly html: string }
    | { readonly kind: 'file'; readonly link: ReadLink; readonly fileName: string; readonly mediaType: string };

export interface AcceptanceToShow {
  readonly request: AcceptanceRequestView;
  readonly content: AcceptanceContent;
  /** The statement the Person accepts, in the locale asked for (Portuguese when it is not written in it). */
  readonly statement: string;
  readonly locale: StatementLocale;
  /** What the screen sends back with the Acceptance. */
  readonly contentHash: string;
  /** Whether Huvela records this level itself (a qualified signature goes through a provider). */
  readonly builtIn: boolean;
}

/** The stored bytes of a version, refused when they no longer hash to what the request recorded. */
async function bytesOf(ctx: OperationContext, input: { storageKey: string; contentHash: string }): Promise<Uint8Array> {
  const stored = await ctx.storage.read(input.storageKey);
  if (!stored) throw notFound('document_version');
  const bytes = new Uint8Array(await new Response(stored.stream).arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== input.contentHash) throw refuse('domain_rule_violated', 'content_changed', ['requestId']);
  return bytes;
}

/**
 * What the acceptance dialog shows for one of the viewer's own requests: the exact text (as stored),
 * the statement in their locale and the hash to send back. Another person's request is not found.
 */
export const acceptanceToShow = defineQuery('documents.acceptanceToShow', async (ctx, input: { requestId: Id; locale?: string | null }): Promise<AcceptanceToShow> => {
  const personId = await linkedPersonOf(ctx);
  const [row] = await ctx.tx.select().from(acceptanceRequest)
    .where(and(eq(acceptanceRequest.organizationId, ctx.organization.id), eq(acceptanceRequest.id, input.requestId)));
  if (!row || personId === null || row.personId !== personId) throw new HuvelaError('not_found', { params: { subject: 'acceptance_request' }, message: 'documents: no acceptance request' });
  return showRequest(ctx, row, input.locale ?? null);
});

/** For an owning coordinator that already authorized the paper ceremony for this relationship. */
export async function acceptanceToShowFor(ctx: OperationContext, input: { requestId: Id; personId: Id; relationshipId: Id; locale?: string | null }): Promise<AcceptanceToShow> {
  const [row] = await ctx.tx.select().from(acceptanceRequest).where(and(
    eq(acceptanceRequest.organizationId, ctx.organization.id), eq(acceptanceRequest.id, input.requestId),
    eq(acceptanceRequest.personId, input.personId), eq(acceptanceRequest.employmentRelationshipId, input.relationshipId),
  ));
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'acceptance_request' }, message: 'documents: no acceptance request' });
  return showRequest(ctx, row, input.locale ?? null);
}

/** What one request shows its Person, who the caller has established (`acceptanceToShow`; a kiosk, `kioskAcceptanceToShow`). */
export async function showRequest(ctx: OperationContext, row: RequestRow, asked: string | null): Promise<AcceptanceToShow> {
  const [version] = await ctx.tx.select().from(documentVersion)
    .where(and(eq(documentVersion.organizationId, ctx.organization.id), eq(documentVersion.id, row.versionId)));
  if (!version) throw notFound('document_version');
  const content: AcceptanceContent = version.mediaType === 'text/html'
    ? { kind: 'html', html: new TextDecoder().decode(await bytesOf(ctx, { storageKey: version.storageKey, contentHash: row.contentHash })) }
    : {
        kind: 'file',
        link: await linkTo(ctx, { storageKey: version.storageKey, fileName: version.fileName, mediaType: version.mediaType, inline: false }),
        fileName: version.fileName,
        mediaType: version.mediaType,
      };
  const locale = statementLocale(asked);
  const [view] = await requestViews(ctx, [row]);
  return {
    request: view!,
    content,
    statement: statementFor(row.level, locale, row.agreedValue),
    locale,
    contentHash: row.contentHash,
    builtIn: BUILT_IN_LEVELS.includes(row.level),
  };
}

/** What a Task or an approval waiting on a request reads: its state and when it was accepted. */
export const acceptanceStatus = defineQuery('documents.acceptanceStatus', async (ctx, input: { requestId: Id }): Promise<Pick<AcceptanceRequestView, 'id' | 'state' | 'versionId' | 'level'> & { acceptedAt: string | null; acceptanceId: Id | null }> => {
  const [row] = await ctx.tx.select().from(acceptanceRequest)
    .where(and(eq(acceptanceRequest.organizationId, ctx.organization.id), eq(acceptanceRequest.id, input.requestId)));
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'acceptance_request' }, message: 'documents: no acceptance request' });
  const [evidence] = await ctx.tx.select({ id: acceptance.id, acceptedAt: acceptance.acceptedAt }).from(acceptance)
    .where(and(eq(acceptance.organizationId, ctx.organization.id), eq(acceptance.requestId, row.id)));
  return { id: row.id, state: row.state, versionId: row.versionId, level: row.level, acceptedAt: evidence?.acceptedAt ?? null, acceptanceId: evidence?.id ?? null };
});

/** The whole record of one Acceptance, as Evidence. */
export interface AcceptanceEvidence extends AcceptanceSummary {
  readonly requestId: Id;
  readonly documentId: Id;
  readonly versionId: Id;
  readonly personId: Id;
  readonly agreedValue: string | null;
  readonly authenticationMethod: AuthenticationMethod;
  readonly hostUserId: string;
  readonly addressHash: string | null;
  readonly userAgent: string | null;
  readonly evidenceHash: string;
  /** The ceremony that completed it with others, and that ceremony's hash. */
  readonly bundleId: Id | null;
  readonly ceremonyHash: string | null;
  /** The paper record it was recorded from, when someone recorded it on the Person's behalf. */
  readonly onBehalfId: Id | null;
}

const ACCEPTANCE_FIELDS = Object.keys(getTableColumns(acceptance)).filter(key => key !== 'id');

/**
 * One Acceptance with everything it proves, for the Person who accepted (the self rule) or a reader
 * of the Document's class under `huvela.documents.view` (written to the access log). Anyone else
 * gets `not_found`.
 */
export const acceptanceEvidence = defineQuery('documents.acceptanceEvidence', async (ctx, input: { acceptanceId: Id }): Promise<AcceptanceEvidence> => {
  const [found] = await ctx.tx.select({ dataClass: acceptance.dataClass }).from(acceptance)
    .where(and(eq(acceptance.organizationId, ctx.organization.id), eq(acceptance.id, input.acceptanceId)));
  if (!found) throw new HuvelaError('not_found', { params: { subject: 'acceptance' }, message: 'documents: no acceptance' });
  const dataClass: DataClass = found.dataClass;
  const reader: { capability: PermissionCode; selfOnly: boolean } = ctx.can(VIEW) ? { capability: VIEW, selfOnly: false } : { capability: SELF, selfOnly: true };
  const rows = await readWithAccess<AcceptanceRow>(ctx, {
    capability: reader.capability,
    subjectKind: acceptanceKind,
    subject: { person: acceptance.personId, relationship: acceptance.employmentRelationshipId, legalEntity: acceptance.legalEntityId },
    tables: acceptance,
    fields: Object.fromEntries(ACCEPTANCE_FIELDS.map(key => [key, [dataClass]])),
    ...(reader.selfOnly ? { selfOnly: true } : {}),
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(acceptance), ...select })
      .from(acceptance)
      .where(and(eq(acceptance.organizationId, ctx.organization.id), eq(acceptance.id, input.acceptanceId), where)) as unknown as Promise<AcceptanceRow[]>,
  });
  const [projected] = rows;
  if (!projected || projected.accessHidden.length > 0) throw new HuvelaError('not_found', { params: { subject: 'acceptance' }, message: 'documents: no acceptance' });
  const row = projected as unknown as AcceptanceRow;
  return {
    ...summary(row),
    requestId: row.requestId,
    documentId: row.documentId,
    versionId: row.versionId,
    personId: row.personId,
    agreedValue: row.agreedValue,
    authenticationMethod: row.authenticationMethod,
    hostUserId: row.hostUserId,
    addressHash: row.addressHash,
    userAgent: row.userAgent,
    evidenceHash: row.evidenceHash,
    bundleId: row.bundleId,
    ceremonyHash: row.ceremonyHash,
    onBehalfId: row.onBehalfId,
  };
});

/** For the privacy module's export: every request asked of a Person, with what they accepted. */
export async function acceptancesAbout(ctx: OperationContext, personId: Id): Promise<AcceptanceRequestView[]> {
  const rows = await ctx.tx.select().from(acceptanceRequest)
    .where(and(eq(acceptanceRequest.organizationId, ctx.organization.id), eq(acceptanceRequest.personId, personId)))
    .orderBy(desc(acceptanceRequest.createdAt));
  return requestViews(ctx, rows);
}

/** An Acceptance request as the record waiting on it sees it. */
export interface SubjectAcceptance {
  readonly requestId: Id;
  readonly documentId: Id;
  readonly personId: Id;
  readonly state: AcceptanceRequestState;
  readonly acceptedAt: string | null;
}

/**
 * The Acceptance requests another record asked for (its `subject`: a Movement, a Task), oldest
 * first, with their state. For the owning area, which decides who may see its own record; the
 * evidence stays behind `acceptanceEvidence`.
 */
export const acceptancesFor = defineQuery('documents.acceptancesFor', async (ctx, input: { subject: { kind: string; id: Id } }): Promise<SubjectAcceptance[]> => {
  const rows = await ctx.tx.select().from(acceptanceRequest)
    .where(and(
      eq(acceptanceRequest.organizationId, ctx.organization.id),
      eq(acceptanceRequest.subjectKind, subjectKinds.parse(input.subject.kind)),
      eq(acceptanceRequest.subjectId, input.subject.id),
    ));
  if (rows.length === 0) return [];
  const accepted = await ctx.tx.select({ requestId: acceptance.requestId, acceptedAt: acceptance.acceptedAt }).from(acceptance)
    .where(and(eq(acceptance.organizationId, ctx.organization.id), inArray(acceptance.requestId, rows.map(row => row.id))));
  const at = new Map(accepted.map(item => [item.requestId, item.acceptedAt]));
  return rows
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
    .map(row => ({ requestId: row.id, documentId: row.documentId, personId: row.personId, state: row.state, acceptedAt: at.get(row.id) ?? null }));
});
