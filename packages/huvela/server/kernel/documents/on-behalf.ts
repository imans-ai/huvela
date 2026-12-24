/**
 * Acceptances recorded on a Person's behalf, and ceremonies that complete several at once
 * (ADR 0156).
 *
 * - `recordAcceptanceOnBehalf(ctx, { acceptanceId, outcome, signedDocument?, signedOn?, witnesses?,
 *   note? })`, under `huvela.documents.manage` for the request's class and Person: a Custodian, a
 *   storeroom clerk or a training coordinator records what happened on paper. `signed` needs the
 *   scanned, hand-signed copy and completes the request with an Acceptance whose method is
 *   `recorded_on_behalf`; `refused` and `unable` need a note, close the request as such and leave
 *   it not accepted. The recorder is whoever's session records it (never an input), and is named
 *   on the record with their Person when linked; nobody records on their own behalf.
 * - `acceptBundle(ctx, { acceptanceIds, ceremony })`: one ceremony, one gesture, several pending
 *   requests of one Person, each completed with its own Acceptance, statement and hash. In the app
 *   (`ceremony.means: 'in_app'`) only that Person, signed in, confirms what `acceptanceBundleToShow`
 *   showed them, by sending back the ceremony's hash. On paper (`means: 'on_behalf'`) one signed
 *   copy is attached to every request. A request that is no longer pending, or a text that changed,
 *   refuses the whole bundle and nothing is recorded.
 * - `recordOnBehalfFor`: the same paper record for a module that authorized the recorder in its
 *   own command (assets' Custodian, safety's storeroom, learning's coordinator, issuance), without
 *   the caller's `huvela.documents.manage`.
 *
 * Hidden: the scanned copy stored as a Document of type `signed_copy` about the same Person (or an
 * existing issued Document named instead); the canonical paper record hashed into the Evidence
 * Chain and its immutable row; the ceremony's hash over every request, version, content hash and
 * statement; one Acceptance and one audit event per request; the events `documents.acceptance.
 * recorded.v1` and `documents.acceptance.declined.v1`; the rows locked in id order.
 * Never exposed: replacing several owners' Acceptances by one composite statement (ADR 0156).
 */
import { createHash } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { type DataClass, linkedPersonOf } from '../access';
import { appendEvidence, recordAuditEvent } from '../audit';
import { type Identified, requireIdentifiedWorker } from '../devices';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, newId } from '../ids';
import { publish } from '../outbox';
import { LocalDate } from '../time';
import {
  type AcceptanceRequestView, type AcceptanceToShow, acceptanceToShow, acceptingPerson, auditAccepted, auditSubject, lockRequest, recordAcceptance, refuse,
  requestViews, showRequest,
} from './acceptance';
import { type Anchors, actorId, authorizeManage, createDocument, lockDocument, readingDate } from './documents';
import {
  KIOSK_LEVELS, type OnBehalfEvidence, type OnBehalfOutcome, type StatementLocale, acceptable, bundleProblem, canonicalCeremony, canonicalOnBehalf, onBehalfProblem,
  statementFor, statementLocale, witnessList,
} from './domain/acceptance';
import { acceptanceDeclined } from './events';
import { acceptanceKind, acceptanceRequestKind, documentSignerKind } from './kinds';
import type { documentSigner } from './schema';
import { acceptance, acceptanceOnBehalf, acceptanceRequest, document, documentVersion } from './schema';
import type { DocumentFile } from './storage';

type RequestRow = typeof acceptanceRequest.$inferSelect;
type DocumentRow = typeof document.$inferSelect;
type SignerRow = typeof documentSigner.$inferSelect;
type OnBehalfRow = typeof acceptanceOnBehalf.$inferSelect;

/** The document type of a scanned, hand-signed copy (a starter item of the document-type Catalog). */
export const SIGNED_COPY_TYPE = 'signed_copy';

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

// ---------------------------------------------------------------------------------------------
// Inputs and views

/**
 * The scanned, hand-signed copy: a file to store as a Document about the same Person (its class is
 * the requests' when they share one; otherwise say which), or an issued Document already stored.
 */
export type SignedDocument
  = | { readonly documentId: Id }
    | { readonly file: DocumentFile; readonly title?: string | null; readonly dataClass?: DataClass | null };

/** What the recorder says happened on paper. */
export interface OnBehalfRecord {
  readonly outcome: OnBehalfOutcome;
  /** Required when signed; may carry a witnessed statement of a refusal. */
  readonly signedDocument?: SignedDocument | null;
  /** The date on the paper; default the day it is recorded, never later. */
  readonly signedOn?: LocalDate | null;
  /** Who saw it, by name (up to five). */
  readonly witnesses?: readonly string[] | null;
  /** What happened; required for a refusal or an inability. */
  readonly note?: string | null;
  /** The locale of the statement kept with a signed Acceptance; default Portuguese. */
  readonly locale?: string | null;
}

/** One record made on someone's behalf, as its reader sees it. */
export interface OnBehalfView {
  readonly id: Id;
  readonly requestId: Id | null;
  readonly signerId: Id | null;
  readonly outcome: OnBehalfOutcome;
  readonly signedDocumentId: Id | null;
  readonly signedVersionId: Id | null;
  /** SHA-256 of the scanned copy's bytes. */
  readonly signedHash: string | null;
  readonly signedOn: LocalDate;
  readonly witnesses: readonly string[];
  readonly note: string | null;
  /** The Host User or principal whose session recorded it, and their Person when linked. */
  readonly recordedBy: string;
  readonly recordedByPersonId: Id | null;
  readonly recordedAt: string;
  readonly bundleId: Id | null;
  readonly evidenceSequence: number;
}

export function onBehalfView(row: OnBehalfRow): OnBehalfView {
  return {
    id: row.id,
    requestId: row.requestId,
    signerId: row.signerId,
    outcome: row.outcome,
    signedDocumentId: row.signedDocumentId,
    signedVersionId: row.signedVersionId,
    signedHash: row.signedHash,
    signedOn: row.signedOn,
    witnesses: row.witnesses,
    note: row.note,
    recordedBy: row.recordedBy,
    recordedByPersonId: row.recordedByPersonId,
    recordedAt: row.recordedAt,
    bundleId: row.bundleId,
    evidenceSequence: row.evidenceSequence,
  };
}

// ---------------------------------------------------------------------------------------------
// The paper record

/** What a paper record answers: a Person's Acceptance Request, or an external signer of a version. */
export type OnBehalfTarget
  = | { readonly kind: 'request'; readonly row: RequestRow }
    | { readonly kind: 'signer'; readonly row: SignerRow };

const anchorsOfTarget = (target: OnBehalfTarget): Anchors => ({
  personId: target.row.personId,
  relationshipId: target.row.employmentRelationshipId,
  legalEntityId: target.row.legalEntityId,
});

/** Refuses a target that can no longer be answered: closed, of a version no longer in force, or at a level paper cannot give. */
async function checkTarget(ctx: CommandContext, target: OnBehalfTarget, documents: Map<Id, DocumentRow>): Promise<void> {
  const owner = documents.get(target.row.documentId) ?? await lockDocument(ctx, target.row.documentId);
  documents.set(owner.id, owner);
  if (target.kind === 'request') {
    const decision = acceptable(target.row, { currentVersionId: owner.currentVersionId, shownHash: target.row.contentHash, confirmed: true });
    if ('refused' in decision) throw refuse('domain_rule_violated', decision.refused, ['acceptanceId']);
    return;
  }
  if (owner.currentVersionId !== target.row.versionId) throw refuse('domain_rule_violated', 'version_superseded', ['signerId']);
  const [answered] = await ctx.tx.select({ id: acceptanceOnBehalf.id }).from(acceptanceOnBehalf)
    .where(and(eq(acceptanceOnBehalf.organizationId, ctx.organization.id), eq(acceptanceOnBehalf.signerId, target.row.id)));
  if (answered) throw refuse('domain_rule_violated', 'acceptance_closed', ['signerId']);
}

/** The scanned copy: stored now as a Document about the same Person, or an issued one already stored. */
async function signedCopy(
  ctx: CommandContext,
  copy: SignedDocument,
  about: { anchors: Anchors; classes: readonly DataClass[] },
): Promise<{ documentId: Id; versionId: Id; sha256: string }> {
  if ('documentId' in copy) {
    const [row] = await ctx.tx.select().from(document)
      .where(and(eq(document.organizationId, ctx.organization.id), eq(document.id, copy.documentId)));
    if (!row || row.currentVersionId === null) throw refuse('invalid_input', 'signed_copy_not_issued', ['signedDocument']);
    if (row.personId !== null && about.anchors.personId !== null && row.personId !== about.anchors.personId) {
      throw refuse('invalid_input', 'signed_copy_of_another_person', ['signedDocument']);
    }
    const [version] = await ctx.tx.select().from(documentVersion)
      .where(and(eq(documentVersion.organizationId, ctx.organization.id), eq(documentVersion.id, row.currentVersionId)));
    return { documentId: row.id, versionId: row.currentVersionId, sha256: version!.sha256 };
  }
  const dataClass = copy.dataClass ?? (about.classes.length === 1 ? about.classes[0]! : null);
  if (dataClass === null) throw refuse('invalid_input', 'signed_copy_class_required', ['signedDocument.dataClass']);
  const created = await createDocument(ctx, {
    type: SIGNED_COPY_TYPE,
    anchors: about.anchors,
    dataClass,
    title: copy.title ?? null,
    file: copy.file,
    issue: true,
  });
  return { documentId: created.document.id, versionId: created.version.id, sha256: created.version.sha256 };
}

/**
 * Writes what someone recorded on paper for each target, in one transaction: the checks first (so a
 * bundle with one closed request records nothing), then the scanned copy once, then per target the
 * chained record, the Acceptance or the closed request, the event and the audit event. Every target
 * is about the same Person. The caller has authorized the recorder.
 */
export async function writeOnBehalf(
  ctx: CommandContext,
  targets: readonly OnBehalfTarget[],
  input: OnBehalfRecord,
  options: { readonly bundleId?: Id | null } = {},
): Promise<{ records: OnBehalfRow[]; requests: RequestRow[] }> {
  const note = input.note?.trim() || null;
  const witnesses = witnessList(input.witnesses);
  const problem = onBehalfProblem({ outcome: input.outcome, hasSignedCopy: !!input.signedDocument, note, witnesses });
  if (problem) throw refuse('invalid_input', problem, [problem === 'signed_copy_required' ? 'signedDocument' : problem === 'note_required' ? 'note' : 'witnesses']);
  const today = readingDate(ctx);
  const signedOn = input.signedOn ?? today;
  if (LocalDate.isAfter(signedOn, today)) throw refuse('invalid_input', 'signed_on_future', ['signedOn']);
  const people = new Set(targets.map(target => target.row.personId ?? `signer:${target.row.id}`));
  if (people.size > 1) throw refuse('invalid_input', 'bundle_of_several_people', ['acceptanceIds']);

  const recordedBy = actorId(ctx);
  const recordedByPersonId = ctx.actor.kind === 'user' ? await linkedPersonOf(ctx) : null;
  if (recordedByPersonId !== null && targets.some(target => target.row.personId === recordedByPersonId)) {
    throw refuse('no_access', 'on_behalf_of_self', ['acceptanceId']);
  }
  const documents = new Map<Id, DocumentRow>();
  for (const target of targets) await checkTarget(ctx, target, documents);

  const first = targets[0]!;
  const copy = input.signedDocument
    ? await signedCopy(ctx, input.signedDocument, { anchors: anchorsOfTarget(first), classes: [...new Set(targets.map(target => target.row.dataClass))] })
    : null;
  const locale: StatementLocale = statementLocale(input.locale);
  const bundleId = options.bundleId ?? null;
  const records: OnBehalfRow[] = [];
  const requests: RequestRow[] = [];
  for (const target of targets) {
    const row = target.row;
    const id = newId();
    const recordedAt = ctx.clock.now();
    const evidence: OnBehalfEvidence = {
      organizationId: ctx.organization.id,
      requestId: target.kind === 'request' ? row.id : null,
      signerId: target.kind === 'signer' ? row.id : null,
      documentId: row.documentId,
      versionId: row.versionId,
      personId: row.personId,
      outcome: input.outcome,
      signedVersionId: copy?.versionId ?? null,
      signedHash: copy?.sha256 ?? null,
      signedOn,
      witnesses,
      note,
      recordedBy,
      recordedByPersonId,
      recordedAt,
      bundleId,
    };
    const evidenceHash = sha256(canonicalOnBehalf(evidence));
    const { sequence } = await appendEvidence(ctx, { source: 'documents.acceptance_on_behalf', id, contentHash: evidenceHash });
    const [record] = await ctx.tx.insert(acceptanceOnBehalf).values({
      id,
      organizationId: ctx.organization.id,
      requestId: target.kind === 'request' ? row.id : null,
      signerId: target.kind === 'signer' ? row.id : null,
      documentId: row.documentId,
      versionId: row.versionId,
      personId: row.personId,
      employmentRelationshipId: row.employmentRelationshipId,
      legalEntityId: row.legalEntityId,
      dataClass: row.dataClass,
      outcome: input.outcome,
      signedDocumentId: copy?.documentId ?? null,
      signedVersionId: copy?.versionId ?? null,
      signedHash: copy?.sha256 ?? null,
      signedOn,
      witnesses,
      note,
      recordedBy,
      recordedByPersonId,
      recordedAt,
      bundleId,
      evidenceHash,
      evidenceSequence: sequence,
    }).returning();
    records.push(record!);
    const recordChange = {
      table: acceptanceOnBehalf,
      id,
      fields: [{ column: acceptanceOnBehalf.outcome, to: input.outcome }, acceptanceOnBehalf.signedVersionId, acceptanceOnBehalf.recordedBy, acceptanceOnBehalf.witnesses, acceptanceOnBehalf.note],
    };
    if (target.kind === 'signer') {
      await recordAuditEvent(ctx, {
        action: input.outcome === 'signed' ? 'documents.signer.signed_on_behalf' : 'documents.signer.declined',
        subject: { kind: documentSignerKind, id: row.id, legalEntityId: row.legalEntityId },
        changes: [recordChange],
      });
      continue;
    }
    const request = target.row;
    if (input.outcome === 'signed') {
      const done = await recordAcceptance(ctx, request, { hostUserId: recordedBy, locale, bundle: bundleId ? { id: bundleId, hash: null } : null, onBehalfId: id });
      requests.push(done.updated);
      await recordAuditEvent(ctx, {
        action: 'documents.acceptance.recorded_on_behalf',
        subject: { kind: acceptanceKind, id: done.id, legalEntityId: request.legalEntityId, personId: request.personId, ...(request.employmentRelationshipId ? { employmentRelationshipId: request.employmentRelationshipId } : {}) },
        changes: [
          recordChange,
          { table: acceptance, id: done.id, fields: [{ column: acceptance.level, to: request.level }, { column: acceptance.contentHash, to: request.contentHash }, acceptance.statement] },
          { table: acceptanceRequest, id: request.id, fields: [{ column: acceptanceRequest.state, from: 'pending', to: 'accepted' }] },
        ],
      });
      continue;
    }
    const [closed] = await ctx.tx.update(acceptanceRequest)
      .set({ state: input.outcome, closedAt: recordedAt, version: request.version + 1 })
      .where(eq(acceptanceRequest.id, request.id))
      .returning();
    requests.push(closed!);
    await publish(ctx, acceptanceDeclined, {
      subject: { kind: acceptanceRequestKind, id: request.id },
      legalEntityId: request.legalEntityId,
      data: { onBehalfId: id, requestId: request.id, outcome: input.outcome, subjectKind: request.subjectKind ?? null, subjectId: request.subjectId ?? null },
    });
    await recordAuditEvent(ctx, {
      action: 'documents.acceptance.declined',
      subject: auditSubject(request),
      changes: [recordChange, { table: acceptanceRequest, id: request.id, fields: [{ column: acceptanceRequest.state, from: 'pending', to: input.outcome }] }],
    });
  }
  return { records, requests };
}

/** Locks the requests named, in id order, refusing an empty, oversized or repeated list. */
async function lockRequests(ctx: CommandContext, ids: readonly Id[]): Promise<RequestRow[]> {
  const problem = bundleProblem(ids);
  if (problem) throw refuse('invalid_input', problem, ['acceptanceIds']);
  const rows: RequestRow[] = [];
  for (const id of [...ids].sort()) rows.push(await lockRequest(ctx, id));
  // Back in the order the caller gave.
  return ids.map(id => rows.find(row => row.id === id)!);
}

const authorizeRequests = async (ctx: CommandContext, rows: readonly RequestRow[]) => {
  for (const row of rows) await authorizeManage(ctx, { personId: row.personId, relationshipId: row.employmentRelationshipId, legalEntityId: row.legalEntityId }, row.dataClass);
};

export interface RecordOnBehalfInput extends OnBehalfRecord {
  /** The pending Acceptance Request the paper answers. */
  readonly acceptanceId: Id;
}

/**
 * Records, on the Person's behalf, what a hand-signed copy says (send the request's version last
 * read): signed (with the scan), refused or unable (with a note). Under `huvela.documents.manage`
 * for the request's class and Person.
 */
export const recordAcceptanceOnBehalf = defineCommand('documents.recordOnBehalf', async (ctx, input: RecordOnBehalfInput): Promise<AcceptanceRequestView> => {
  const row = await lockRequest(ctx, input.acceptanceId);
  await authorizeRequests(ctx, [row]);
  ctx.expectVersion(row.version);
  const { requests } = await writeOnBehalf(ctx, [{ kind: 'request', row }], input);
  const [view] = await requestViews(ctx, requests);
  return view!;
});

/**
 * The same paper record, of one request or several on one signed copy, for a module that
 * authorized the recorder in its own command: no `huvela.documents.manage` is asked. Returns the
 * requests as closed.
 */
export async function recordOnBehalfFor(ctx: CommandContext, input: OnBehalfRecord & { readonly acceptanceIds: readonly Id[] }): Promise<AcceptanceRequestView[]> {
  const rows = await lockRequests(ctx, input.acceptanceIds);
  const { requests } = await writeOnBehalf(ctx, rows.map(row => ({ kind: 'request' as const, row })), input, { bundleId: rows.length > 1 ? newId() : null });
  return requestViews(ctx, requests);
}

// ---------------------------------------------------------------------------------------------
// The ceremony

/** What a ceremony shows: every request with its text and statement, and the hash to send back. */
export interface BundleToShow {
  readonly items: readonly AcceptanceToShow[];
  readonly locale: StatementLocale;
  /** The ceremony's hash: what `acceptBundle` takes back as `ceremony.hash`. */
  readonly hash: string;
}

const ceremonyHashOf = (rows: readonly Pick<RequestRow, 'id' | 'version' | 'contentHash' | 'level' | 'agreedValue'>[], locale: StatementLocale) =>
  sha256(canonicalCeremony(rows.map(row => ({ requestId: row.id, version: row.version, contentHash: row.contentHash, statement: statementFor(row.level, locale, row.agreedValue) })), locale));

/**
 * What the ceremony dialog shows the viewer for several of their own pending requests: each text
 * as stored with its statement, in their locale, and the ceremony's hash. Anyone else's request is
 * not found.
 */
export const acceptanceBundleToShow = defineQuery('documents.acceptanceBundleToShow', async (ctx, input: { acceptanceIds: readonly Id[]; locale?: string | null }): Promise<BundleToShow> => {
  const problem = bundleProblem(input.acceptanceIds);
  if (problem) throw refuse('invalid_input', problem, ['acceptanceIds']);
  const locale = statementLocale(input.locale);
  const items: AcceptanceToShow[] = [];
  for (const requestId of input.acceptanceIds) items.push(await acceptanceToShow(ctx, { requestId, locale }));
  const rows = await ctx.tx.select().from(acceptanceRequest)
    .where(and(eq(acceptanceRequest.organizationId, ctx.organization.id), inArray(acceptanceRequest.id, [...input.acceptanceIds])));
  return { items, locale, hash: ceremonyHashOf(rows, locale) };
});

const belongsToWorker = (row: RequestRow, worker: Identified) => row.personId === worker.personId && row.employmentRelationshipId === worker.relationshipId;

/** A coordinator shows these terms only after identifying the worker in the same transaction. */
export async function kioskBundleToShow(ctx: OperationContext, input: { worker: Identified; acceptanceIds: readonly Id[]; locale?: string | null }): Promise<BundleToShow & { hashFor(ids: readonly Id[]): string }> {
  requireIdentifiedWorker(ctx, input.worker);
  const problem = bundleProblem(input.acceptanceIds);
  if (problem) throw refuse('invalid_input', problem, ['acceptanceIds']);
  const locale = statementLocale(input.locale);
  const rows = await ctx.tx.select().from(acceptanceRequest)
    .where(and(eq(acceptanceRequest.organizationId, ctx.organization.id), inArray(acceptanceRequest.id, [...input.acceptanceIds])));
  if (rows.length !== input.acceptanceIds.length || rows.some(row => !belongsToWorker(row, input.worker))) {
    throw new HuvelaError('not_found', { message: 'No such Acceptance Request for the identified relationship' });
  }
  const items = await Promise.all(rows.map(row => showRequest(ctx, row, locale)));
  return { items, locale, hash: ceremonyHashOf(rows, locale), hashFor: ids => ceremonyHashOf(rows.filter(row => ids.includes(row.id)), locale) };
}

/** How the ceremony was performed: by the Person in the app, or on paper recorded on their behalf. */
export type BundleCeremony
  = | {
    readonly means: 'in_app';
    /** The hash `acceptanceBundleToShow` returned. */
    readonly hash: string;
    readonly locale?: string | null;
    /** The Person ticked the one confirmation. */
    readonly confirmed: boolean;
  }
  | { readonly means: 'kiosk_pin'; readonly worker: Identified; readonly hash: string; readonly locale?: string | null; readonly confirmed: boolean }
  | ({ readonly means: 'on_behalf' } & OnBehalfRecord);

export interface AcceptBundleInput {
  /** The pending Acceptance Requests of one Person the ceremony completes. */
  readonly acceptanceIds: readonly Id[];
  readonly ceremony: BundleCeremony;
}

export interface BundleResult {
  readonly bundleId: Id;
  readonly requests: readonly AcceptanceRequestView[];
}

/**
 * Completes several pending requests of one Person in one ceremony, each with its own Acceptance.
 * In the app only that Person, signed in, can, confirming what they were shown; on paper someone
 * under `huvela.documents.manage` for every request attaches one signed copy to all of them. A
 * request no longer pending, or a ceremony whose content changed, refuses the whole bundle.
 */
export const acceptBundle = defineCommand('documents.acceptBundle', async (ctx, input: AcceptBundleInput): Promise<BundleResult> => {
  const bundleId = newId();
  const { ceremony } = input;
  if (ceremony.means === 'on_behalf') {
    const rows = await lockRequests(ctx, input.acceptanceIds);
    await authorizeRequests(ctx, rows);
    const { requests } = await writeOnBehalf(ctx, rows.map(row => ({ kind: 'request' as const, row })), ceremony, { bundleId });
    return { bundleId, requests: await requestViews(ctx, requests) };
  }
  const worker = ceremony.means === 'kiosk_pin' ? ceremony.worker : null;
  if (worker) requireIdentifiedWorker(ctx, worker);
  const viewer = worker ? { personId: worker.personId, hostUserId: `device:${worker.deviceId}` } : await acceptingPerson(ctx);
  const rows = await lockRequests(ctx, input.acceptanceIds);
  if (rows.some(row => worker ? !belongsToWorker(row, worker) : row.personId !== viewer.personId)) throw refuse('no_access', 'acceptance_not_yours', ['acceptanceIds']);
  const locale = statementLocale(ceremony.locale);
  for (const row of rows) {
    if (worker && !KIOSK_LEVELS.includes(row.level)) throw refuse('domain_rule_violated', 'kiosk_acknowledgement_only', ['acceptanceIds']);
    const owner = await lockDocument(ctx, row.documentId);
    const decision = acceptable(row, { currentVersionId: owner.currentVersionId, shownHash: row.contentHash, confirmed: true });
    if ('refused' in decision) throw refuse('domain_rule_violated', decision.refused, ['acceptanceIds']);
  }
  const hash = ceremonyHashOf(rows, locale);
  if (ceremony.hash.toLowerCase() !== hash) throw refuse('invalid_input', 'content_changed', ['ceremony.hash']);
  if (!ceremony.confirmed) throw refuse('invalid_input', 'confirmation_required', ['ceremony.confirmed']);
  const updated: RequestRow[] = [];
  for (const row of rows) {
    const done = await recordAcceptance(ctx, row, { hostUserId: viewer.hostUserId, locale, bundle: { id: bundleId, hash }, ...(worker ? { deviceId: worker.deviceId } : {}) });
    updated.push(done.updated);
    await auditAccepted(ctx, row, done.id, { bundled: true, atKiosk: worker !== null });
  }
  return { bundleId, requests: await requestViews(ctx, updated) };
});

// ---------------------------------------------------------------------------------------------
// Reading

/** The paper records of some requests or signers, by id of what they answer. For the module's own reads. */
export async function onBehalfRecords(ctx: OperationContext, input: { requestIds?: readonly Id[]; signerIds?: readonly Id[] }): Promise<OnBehalfRow[]> {
  const requestIds = [...new Set(input.requestIds ?? [])];
  const signerIds = [...new Set(input.signerIds ?? [])];
  const rows: OnBehalfRow[] = [];
  if (requestIds.length > 0) {
    rows.push(...await ctx.tx.select().from(acceptanceOnBehalf)
      .where(and(eq(acceptanceOnBehalf.organizationId, ctx.organization.id), inArray(acceptanceOnBehalf.requestId, requestIds))));
  }
  if (signerIds.length > 0) {
    rows.push(...await ctx.tx.select().from(acceptanceOnBehalf)
      .where(and(eq(acceptanceOnBehalf.organizationId, ctx.organization.id), inArray(acceptanceOnBehalf.signerId, signerIds))));
  }
  return rows;
}

/** For the privacy module's export: every paper record made on a Person's behalf. */
export async function onBehalfAbout(ctx: OperationContext, personId: Id): Promise<OnBehalfView[]> {
  const rows = await ctx.tx.select().from(acceptanceOnBehalf)
    .where(and(eq(acceptanceOnBehalf.organizationId, ctx.organization.id), eq(acceptanceOnBehalf.personId, personId)));
  return rows.map(onBehalfView);
}
