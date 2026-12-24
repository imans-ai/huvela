/**
 * Treatment Requests (ADR 0041): the commands.
 *
 * - `requestTreatment(ctx, { relationshipId, day, operations, justifications, reason?, submit?, requestId? })`:
 *   the worker, their manager or a time specialist asks to include a mark that was not recorded,
 *   to disregard an original punch (kept, excluded from calculation), to hint a pairing, or to
 *   justify a deviation inside the day. Saved as a draft (`submit: false`) or submitted: HR's apply
 *   at once with a mandatory reason, except a `disregard`, which goes to a second holder; the
 *   worker's and the manager's open an Approval Case. A later request on the same day supersedes an
 *   open one. A draft, a returned request or one that `needs_revision` is sent again with its
 *   `requestId` (and its version).
 * - `withdrawTreatment(ctx, { requestId, reason? })`: the requester (or the worker) withdraws an
 *   open request.
 * - `decideTreatment(ctx, { requestId, outcome, comment? })`: the approver decides the active step
 *   of the request's case from a queue (the Inbox decides the same case).
 * - `justifyInBulk(ctx, { items, reasonCode, disposition, note })`: a time specialist justifies
 *   many days and people at once (a kiosk outage, a company event); applied directly with the note
 *   as its reason. Bulk inclusion of marks is not offered.
 *
 * Nothing here writes to the Recorder Journal, edits or deletes a punch, presents an inclusion as
 * an original, or lets anyone decide their own request. A whole day without marks is not treated
 * here: it is time off's (`classifyGap`).
 */
import { and, eq } from 'drizzle-orm';
import { cancelCase, decideCase, openCase } from '../../../kernel/approvals';
import { type AuditChange, recordAuditEvent } from '../../../kernel/audit';
import { resolveCatalogItem } from '../../../kernel/catalog';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { linkedPersonOf } from '../../../kernel/access';
import { LocalDate } from '../../../kernel/time';
import { type TreatmentRequestRow, announceJustifications, applyRequest, auditSubjectOf, basisFingerprint, marksAround, openRequestsOn } from './apply';
import { justificationReason } from './catalogs';
import { type JustificationInput, MAX_BULK_ITEMS, type OperationInput, checkRequest, submissionPath } from './domain/requests';
import { justificationKind, treatmentRequestKind } from './kinds';
import { TREATMENT_TYPE, treatmentFacts } from './request-types';
import { type Deviation, type Disposition, worktimeJustification, worktimeTreatmentOperation, worktimeTreatmentRequest } from './schema';
import { type RelationshipSubject, actingAs, actorId, authorizeSpecialist, cleanText, refusal, relationshipSubject, touchDay } from './shared';
import { type TreatmentRequestView, requestViews } from './views';

export interface RequestTreatmentInput {
  readonly relationshipId: Id;
  /** The Operational Day the request is about. */
  readonly day: LocalDate;
  readonly operations: readonly OperationInput[];
  readonly justifications: readonly JustificationInput[];
  /** Why; required for HR's direct application and for a `disregard` without its own reason. */
  readonly reason?: string | null;
  /** Default `true`; `false` keeps a draft. */
  readonly submit?: boolean;
  /** A draft, a returned request or one that needs revision, to send again. */
  readonly requestId?: Id | null;
}

/** Checks that every reason code is an item of the justification-reason Catalog on the day. */
export async function checkReasons(ctx: CommandContext, legalEntityId: Id, day: LocalDate, codes: readonly (string | null | undefined)[]): Promise<void> {
  for (const code of new Set(codes.filter((item): item is string => typeof item === 'string' && item !== ''))) {
    try {
      await resolveCatalogItem(ctx, { kind: justificationReason.key, code, on: day, legalEntityId });
    }
    catch (error) {
      if (HuvelaError.is(error, 'not_found') || HuvelaError.is(error, 'invalid_input')) throw refusal('invalid_input', 'unknown_reason', 'reasonCode');
      throw error;
    }
  }
}

async function lockRequest(ctx: CommandContext, id: Id): Promise<TreatmentRequestRow> {
  const [row] = await ctx.tx.select().from(worktimeTreatmentRequest)
    .where(and(eq(worktimeTreatmentRequest.organizationId, ctx.organization.id), eq(worktimeTreatmentRequest.id, id)))
    .for('update');
  if (!row) throw refusal('not_found', 'request_not_found', 'requestId');
  return row;
}

/** Ends the request's open Approval Case, if it still has one. */
async function endCase(ctx: CommandContext, row: TreatmentRequestRow, reason: string): Promise<void> {
  if (!row.approvalCaseId) return;
  try {
    await cancelCase(ctx, { caseId: row.approvalCaseId, reason });
  }
  catch (error) {
    // Already decided or closed (an approval whose basis changed): nothing is left to cancel.
    if (!HuvelaError.is(error, 'domain_rule_violated')) throw error;
  }
}

/** Supersedes the other open requests of the same day, ending their cases. */
async function supersedeOthers(ctx: CommandContext, row: TreatmentRequestRow): Promise<void> {
  for (const other of await openRequestsOn(ctx, row.relationshipId, row.operationalDay, row.id)) {
    await ctx.tx.update(worktimeTreatmentRequest)
      .set({ state: 'superseded', supersededBy: row.id, version: other.version + 1 })
      .where(and(eq(worktimeTreatmentRequest.organizationId, ctx.organization.id), eq(worktimeTreatmentRequest.id, other.id)));
    await endCase(ctx, other, `superseded by ${row.id}`);
    await recordAuditEvent(ctx, {
      action: 'worktime.treatment.superseded',
      subject: auditSubjectOf(treatmentRequestKind, other),
      changes: [{ table: worktimeTreatmentRequest, id: other.id, fields: [{ column: worktimeTreatmentRequest.state, from: other.state, to: 'superseded' }] }],
    });
  }
}

/** Opens (or amends) the request's Approval Case. */
async function submitToApproval(ctx: CommandContext, row: TreatmentRequestRow, hasDisregard: boolean): Promise<Id> {
  const opened = await openCase(ctx, {
    requestType: TREATMENT_TYPE,
    subject: { kind: treatmentRequestKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    revision: String(row.version),
    facts: treatmentFacts({ origin: row.origin, hasDisregard, legalEntityId: row.legalEntityId }),
  });
  if (opened.status === 'not_coverable') throw refusal('domain_rule_violated', 'route_not_coverable');
  return opened.caseId;
}

function invalidRequest(problems: readonly { rule: string; path: readonly (string | number)[] }[]): HuvelaError {
  const first = problems[0]?.rule ?? 'empty_request';
  return new HuvelaError('invalid_input', {
    i18nKey: `huvela.worktime.treatment.errors.${first}`,
    message: 'worktime treatment: the request is not valid',
    details: { rule: first, issues: problems.map(problem => ({ path: problem.path.map(String), code: problem.rule, message: `huvela.worktime.treatment.errors.${problem.rule}` })) },
  });
}

function inRelationship(subject: RelationshipSubject, day: LocalDate): boolean {
  return LocalDate.compare(day, subject.start) >= 0 && (subject.end === null || LocalDate.compare(day, subject.end) <= 0);
}

export const requestTreatment = defineCommand('worktime.requestTreatment', async (ctx, input: RequestTreatmentInput): Promise<TreatmentRequestView> => {
  const day = LocalDate.parse(input.day);
  const subject = await relationshipSubject(ctx, input.relationshipId);
  const origin = await actingAs(ctx, subject);
  if (!inRelationship(subject, day)) throw refusal('invalid_input', 'day_outside_relationship', 'day');
  const reason = cleanText(input.reason, 'reason');
  const submit = input.submit ?? true;
  const marks = await marksAround(ctx, subject.relationshipId, day);
  const problems = checkRequest({
    day,
    operations: input.operations,
    justifications: input.justifications,
    reason,
    marks,
    reasonRequired: submit && origin === 'hr',
  });
  if (problems.length > 0) throw invalidRequest(problems);
  await checkReasons(ctx, subject.legalEntityId, day, [
    ...input.operations.map(operation => operation.reasonCode),
    ...input.justifications.map(justification => justification.reasonCode),
  ]);

  const now = ctx.clock.now();
  const by = actorId(ctx);
  const basis = await basisFingerprint(ctx, subject.relationshipId, day, marks);
  const hasDisregard = input.operations.some(operation => operation.kind === 'disregard');
  const state = submit ? 'requested' as const : 'draft' as const;

  let row: TreatmentRequestRow;
  if (input.requestId) {
    const earlier = await lockRequest(ctx, input.requestId);
    ctx.expectVersion(earlier.version);
    if (earlier.requestedBy !== by) throw refusal('no_access', 'not_your_request');
    if (earlier.relationshipId !== subject.relationshipId || earlier.operationalDay !== day) throw refusal('invalid_input', 'request_of_another_day', 'requestId');
    if (earlier.state !== 'draft' && earlier.state !== 'needs_revision') throw refusal('domain_rule_violated', 'request_not_editable');
    await ctx.tx.delete(worktimeTreatmentOperation)
      .where(and(eq(worktimeTreatmentOperation.organizationId, ctx.organization.id), eq(worktimeTreatmentOperation.requestId, earlier.id)));
    await ctx.tx.delete(worktimeJustification)
      .where(and(eq(worktimeJustification.organizationId, ctx.organization.id), eq(worktimeJustification.requestId, earlier.id)));
    const [updated] = await ctx.tx.update(worktimeTreatmentRequest)
      .set({
        state,
        reason,
        basisFingerprint: basis,
        needsSecondHolder: origin === 'hr' && hasDisregard,
        requestedAt: submit ? now : null,
        decidedAt: null,
        decisionComment: null,
        version: earlier.version + 1,
      })
      .where(and(eq(worktimeTreatmentRequest.organizationId, ctx.organization.id), eq(worktimeTreatmentRequest.id, earlier.id)))
      .returning();
    if (!updated) throw refusal('not_found', 'request_not_found', 'requestId');
    row = updated;
  }
  else {
    const [created] = await ctx.tx.insert(worktimeTreatmentRequest).values({
      id: newId(),
      organizationId: ctx.organization.id,
      personId: subject.personId,
      relationshipId: subject.relationshipId,
      legalEntityId: subject.legalEntityId,
      operationalDay: day,
      state,
      origin,
      requestedBy: by,
      requesterPersonId: await linkedPersonOf(ctx),
      requestedAt: submit ? now : null,
      reason,
      basisFingerprint: basis,
      needsSecondHolder: origin === 'hr' && hasDisregard,
    }).returning();
    if (!created) throw new TypeError('The Treatment Request was not inserted');
    row = created;
  }

  const written: AuditChange[] = [];
  if (input.operations.length > 0) {
    const operations = await ctx.tx.insert(worktimeTreatmentOperation).values(input.operations.map((operation, position) => ({
      id: newId(),
      organizationId: ctx.organization.id,
      requestId: row.id,
      relationshipId: subject.relationshipId,
      operationalDay: day,
      position,
      kind: operation.kind,
      targetJournalId: operation.kind === 'include' ? null : (operation.targetJournalId as Id | null | undefined) ?? null,
      instant: operation.kind === 'include' ? operation.instant ?? null : null,
      timeZone: operation.kind === 'include' ? operation.timeZone ?? null : null,
      direction: operation.kind === 'disregard' ? null : operation.direction ?? null,
      pairDay: operation.kind === 'pair' ? operation.pairDay ?? null : null,
      reasonCode: operation.reasonCode ?? null,
      note: cleanText(operation.note, 'note', 1000),
    }))).returning({ id: worktimeTreatmentOperation.id });
    written.push(...operations.map(operation => ({ table: worktimeTreatmentOperation, id: operation.id, fields: [worktimeTreatmentOperation.kind] })));
  }
  if (input.justifications.length > 0) {
    const justifications = await ctx.tx.insert(worktimeJustification).values(input.justifications.map(justification => ({
      id: newId(),
      organizationId: ctx.organization.id,
      personId: subject.personId,
      relationshipId: subject.relationshipId,
      legalEntityId: subject.legalEntityId,
      requestId: row.id,
      operationalDay: day,
      deviation: justification.deviation,
      reasonCode: justification.reasonCode,
      disposition: justification.disposition,
      seconds: justification.seconds ?? null,
      evidenceDocumentIds: [...(justification.evidenceDocumentIds ?? [])],
      note: cleanText(justification.note, 'note', 1000),
      createdBy: by,
    }))).returning({ id: worktimeJustification.id });
    written.push(...justifications.map(justification => ({ table: worktimeJustification, id: justification.id, fields: [worktimeJustification.deviation] })));
  }

  await recordAuditEvent(ctx, {
    action: submit ? 'worktime.treatment.requested' : 'worktime.treatment.drafted',
    subject: auditSubjectOf(treatmentRequestKind, row),
    ...(reason ? { reason } : {}),
    changes: [
      { table: worktimeTreatmentRequest, id: row.id, fields: [{ column: worktimeTreatmentRequest.state, to: row.state }, { column: worktimeTreatmentRequest.origin, to: origin }] },
      ...written,
    ],
  });

  if (submit) {
    await supersedeOthers(ctx, row);
    if (submissionPath(origin, input.operations) === 'apply') {
      row = await applyRequest(ctx, row, { action: 'worktime.treatment.applied_directly', reason });
    }
    else {
      const caseId = await submitToApproval(ctx, row, hasDisregard);
      await ctx.tx.update(worktimeTreatmentRequest).set({ approvalCaseId: caseId })
        .where(and(eq(worktimeTreatmentRequest.organizationId, ctx.organization.id), eq(worktimeTreatmentRequest.id, row.id)));
      row = { ...row, approvalCaseId: caseId };
      // A request that waits is a `pending_treatment` finding of its day until it is decided.
      await touchDay(ctx, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, day, cause: 'treatment' });
    }
  }
  const [view] = await requestViews(ctx, [row]);
  return view!;
});

export const withdrawTreatment = defineCommand('worktime.withdrawTreatment', async (ctx, input: { requestId: Id; reason?: string | null }): Promise<TreatmentRequestView> => {
  const row = await lockRequest(ctx, input.requestId);
  ctx.expectVersion(row.version);
  const me = await linkedPersonOf(ctx);
  if (row.requestedBy !== actorId(ctx) && (me === null || me !== row.personId)) throw refusal('no_access', 'not_your_request');
  if (row.state !== 'draft' && row.state !== 'requested' && row.state !== 'needs_revision') throw refusal('domain_rule_violated', 'request_not_open');
  const reason = cleanText(input.reason, 'reason');
  const [updated] = await ctx.tx.update(worktimeTreatmentRequest)
    .set({ state: 'withdrawn', decidedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(worktimeTreatmentRequest.organizationId, ctx.organization.id), eq(worktimeTreatmentRequest.id, row.id)))
    .returning();
  await endCase(ctx, row, reason ?? 'withdrawn by the requester');
  await recordAuditEvent(ctx, {
    action: 'worktime.treatment.withdrawn',
    subject: auditSubjectOf(treatmentRequestKind, row),
    ...(reason ? { reason } : {}),
    changes: [{ table: worktimeTreatmentRequest, id: row.id, fields: [{ column: worktimeTreatmentRequest.state, from: row.state, to: 'withdrawn' }] }],
  });
  if (row.state !== 'draft') await touchDay(ctx, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, day: row.operationalDay, cause: 'treatment' });
  const [view] = await requestViews(ctx, [updated!]);
  return view!;
});

/**
 * The approver decides from a queue: the same decision the Inbox records on the request's case,
 * with the same authority re-check (the approvals kernel refuses anyone who is not the step's
 * approver, the requester and the worker the request is about).
 */
export const decideTreatment = defineCommand('worktime.decideTreatment', async (ctx, input: { requestId: Id; outcome: 'approve' | 'reject' | 'return'; comment?: string | null }): Promise<TreatmentRequestView> => {
  const row = await lockRequest(ctx, input.requestId);
  ctx.expectVersion(row.version);
  if (row.state !== 'requested' || row.approvalCaseId === null) throw refusal('domain_rule_violated', 'request_not_pending');
  const comment = cleanText(input.comment, 'comment');
  if (input.outcome !== 'approve' && comment === null) throw refusal('invalid_input', 'comment_required', 'comment');
  await decideCase(ctx, { caseId: row.approvalCaseId, outcome: input.outcome === 'approve' ? 'approved' : input.outcome === 'reject' ? 'rejected' : 'returned', comment });
  const [after] = await ctx.tx.select().from(worktimeTreatmentRequest)
    .where(and(eq(worktimeTreatmentRequest.organizationId, ctx.organization.id), eq(worktimeTreatmentRequest.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'worktime.treatment.decided',
    subject: auditSubjectOf(treatmentRequestKind, row),
    ...(comment ? { reason: comment } : {}),
  });
  const [view] = await requestViews(ctx, [after ?? row]);
  return view!;
});

export interface BulkJustificationInput {
  readonly items: readonly { readonly relationshipId: Id; readonly day: LocalDate; readonly deviation: Deviation; readonly seconds?: number | null }[];
  readonly reasonCode: string;
  readonly disposition: Disposition;
  readonly note: string;
  readonly evidenceDocumentIds?: readonly string[];
}

/** HR justifies many days and people at once; applied directly with the note as its reason. */
export const justifyInBulk = defineCommand('worktime.justifyInBulk', async (ctx, input: BulkJustificationInput): Promise<{ batchId: Id; count: number }> => {
  const note = cleanText(input.note, 'note');
  if (note === null) throw refusal('invalid_input', 'reason_required', 'note');
  if (input.items.length === 0 || input.items.length > MAX_BULK_ITEMS) throw refusal('invalid_input', 'bulk_size', 'items');
  const subjects = new Map<Id, RelationshipSubject>();
  for (const item of input.items) {
    if (subjects.has(item.relationshipId)) continue;
    const subject = await relationshipSubject(ctx, item.relationshipId);
    await authorizeSpecialist(ctx, subject);
    subjects.set(item.relationshipId, subject);
  }
  const items = input.items.map((item) => {
    const subject = subjects.get(item.relationshipId)!;
    const day = LocalDate.parse(item.day);
    if (!inRelationship(subject, day)) throw refusal('invalid_input', 'day_outside_relationship', 'items');
    return { item, subject, day };
  });
  for (const { subject, day } of items) await checkReasons(ctx, subject.legalEntityId, day, [input.reasonCode]);
  const batchId = newId();
  const by = actorId(ctx);
  const now = ctx.clock.now();
  const rows = await ctx.tx.insert(worktimeJustification).values(items.map(({ item, subject, day }) => ({
    id: newId(),
    organizationId: ctx.organization.id,
    personId: subject.personId,
    relationshipId: subject.relationshipId,
    legalEntityId: subject.legalEntityId,
    requestId: null,
    batchId,
    operationalDay: day,
    deviation: item.deviation,
    reasonCode: input.reasonCode,
    disposition: input.disposition,
    seconds: item.seconds ?? null,
    evidenceDocumentIds: [...(input.evidenceDocumentIds ?? [])],
    note,
    appliedAt: now,
    createdBy: by,
  }))).returning();
  for (const row of rows) {
    await recordAuditEvent(ctx, {
      action: 'worktime.justification.applied_in_bulk',
      subject: auditSubjectOf(justificationKind, row),
      reason: note,
      changes: [{ table: worktimeJustification, id: row.id, fields: [worktimeJustification.deviation, worktimeJustification.disposition] }],
    });
  }
  await announceJustifications(ctx, rows.map(row => ({ id: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, day: row.operationalDay })));
  return { batchId, count: rows.length };
});
