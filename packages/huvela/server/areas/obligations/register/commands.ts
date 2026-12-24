/**
 * What a person does to an Obligation: deliver it with evidence, find that it does not apply, waive
 * an Organization-defined one, and decide about one whose trigger was reversed after delivery. Each
 * checks the Host Permission and, for an obligation about a person, the access module; locks the
 * row, checks the expected version and records an audit event. The counterparty's responses (a
 * return, a receipt on a filing) are the `responses` group's.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { getDocument } from '../../../kernel/documents';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { authorizeObligationWrite } from './access';
import { type EvidenceLevel, attemptProblem, canMarkNotApplicable, canWaive, daysLate, isLive, stateAfterAttempt } from './domain/obligation';
import { refuse } from './errors';
import { obligationFulfilled } from './events';
import { OBLIGATIONS_CONFIGURE, OBLIGATIONS_MANAGE, actorId, obligationKind, obligationsToday, requirePermission } from './kinds';
import { auditSubject } from './opening';
import { obligationsAttempt, obligationsObligation } from './schema';
import { startGeneration } from './work';

type ObligationRow = typeof obligationsObligation.$inferSelect;

/** What every command answers with: enough for a page to refresh its row. */
export interface ObligationChange {
  readonly id: Id;
  readonly state: ObligationRow['state'];
  readonly decisionNeeded: boolean;
  readonly version: number;
}

const changeOf = (row: ObligationRow): ObligationChange => ({ id: row.id, state: row.state, decisionNeeded: row.decisionNeeded, version: row.version });

async function update(ctx: CommandContext, row: ObligationRow, values: Partial<typeof obligationsObligation.$inferInsert>): Promise<ObligationRow> {
  const [updated] = await ctx.tx.update(obligationsObligation)
    .set({ ...values, version: row.version + 1, updatedAt: ctx.clock.now() })
    .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), eq(obligationsObligation.id, row.id)))
    .returning();
  return updated!;
}

function reasonOf(text: string): string {
  const reason = text.trim();
  if (reason.length === 0) throw refuse('invalid_input', 'reason_required', ['reason']);
  return reason;
}

export interface RecordAttemptInput {
  readonly obligationId: Id;
  readonly level: EvidenceLevel;
  readonly deliveredOn: LocalDate;
  readonly documentId?: Id | null;
  readonly receipt?: string | null;
  readonly paymentProof?: boolean | null;
  readonly note?: string | null;
  /** The external party the analyst records for, when the processor delivered. */
  readonly onBehalfOf?: string | null;
}

/**
 * Records a delivery with its evidence: the deliverer's word (`claimed`), a Document (`document`)
 * or the counterparty's receipt (`receipt`). The Obligation is fulfilled when the evidence meets its
 * definition, otherwise delivered with evidence missing, which stays live and turns overdue after
 * the due date: inputs handed to the accountant never paint a filing green. Lateness is stored at
 * delivery. A later attempt with stronger evidence completes it.
 */
export const recordAttempt = defineCommand('obligations.recordAttempt', async (ctx, input: RecordAttemptInput): Promise<ObligationChange> => {
  const row = await authorizeObligationWrite(ctx, input.obligationId, OBLIGATIONS_MANAGE);
  ctx.expectVersion(row.version);
  return changeOf(await writeAttempt(ctx, row, input));
});

/**
 * The write of an attempt, after access and version were checked (the command) or by the demo,
 * which holds no Grant: the rules of delivery, the immutable attempt, the state, the audit event and
 * the fulfilment event.
 */
export async function writeAttempt(ctx: CommandContext, row: ObligationRow, input: Omit<RecordAttemptInput, 'obligationId'>): Promise<ObligationRow> {
  if (!isLive(row.state)) throw refuse('domain_rule_violated', 'obligation_closed');
  const deliveredOn = LocalDate.parse(input.deliveredOn);
  if (LocalDate.compare(deliveredOn, obligationsToday(ctx)) > 0) throw refuse('invalid_input', 'delivered_in_future', ['deliveredOn']);
  const evidence = {
    level: input.level,
    paymentProof: input.paymentProof ?? false,
    documentId: input.documentId ?? null,
    receipt: input.receipt?.trim() || null,
  };
  const problem = attemptProblem(evidence);
  if (problem) throw refuse('invalid_input', problem, [problem === 'receipt_required' ? 'receipt' : 'documentId']);
  if (evidence.documentId) await getDocument(ctx, { id: evidence.documentId });
  const [attempt] = await ctx.tx.insert(obligationsAttempt).values({
    organizationId: ctx.organization.id,
    obligationId: row.id,
    level: evidence.level,
    paymentProof: evidence.paymentProof,
    deliveredOn,
    documentId: evidence.documentId,
    receipt: evidence.receipt,
    note: input.note?.trim() || null,
    recordedBy: actorId(ctx),
    onBehalfOf: input.onBehalfOf?.trim() || null,
    recordedAt: ctx.clock.now(),
  }).returning();
  const state = stateAfterAttempt(row.completion, evidence);
  // Lateness is kept from the first delivery; a stronger attempt later does not move it.
  const first = row.deliveredOn ?? deliveredOn;
  const late = daysLate(row.dueOn, first);
  const updated = await update(ctx, row, {
    state,
    deliveredOn: first,
    deliveredLate: late > 0,
    daysLate: late,
    ...(state === 'fulfilled' ? { closedAt: ctx.clock.now() } : {}),
  });
  await recordAuditEvent(ctx, {
    action: state === 'fulfilled' ? 'obligations.obligation.fulfilled' : 'obligations.obligation.delivered',
    subject: auditSubject(row),
    changes: [
      { table: obligationsAttempt, id: attempt!.id, fields: [obligationsAttempt.level, obligationsAttempt.deliveredOn, obligationsAttempt.documentId, obligationsAttempt.receipt] },
      { table: obligationsObligation, id: row.id, fields: [obligationsObligation.state, obligationsObligation.daysLate] },
    ],
  });
  if (state === 'fulfilled') {
    await publish(ctx, obligationFulfilled, {
      subject: { kind: obligationKind, id: row.id },
      legalEntityId: row.legalEntityId,
      data: { obligationId: row.id, legalEntityId: row.legalEntityId, definitionCode: row.definitionCode, relationshipId: row.relationshipId,
        fulfilledOn: deliveredOn, ...(row.producer === 'time-off.reportable_leaves' ? { factReference: row.factReference } : {}) },
    });
  }
  return updated;
}

/** How a person closes an Obligation by hand. */
export type Closure = 'not_applicable' | 'waived';

/** The write of a closure, after access and version were checked (the command) or by the demo. */
export async function writeClosure(ctx: CommandContext, row: ObligationRow, input: { closure: Closure; reason: string }): Promise<ObligationRow> {
  if (input.closure === 'not_applicable' && !canMarkNotApplicable(row.state)) throw refuse('domain_rule_violated', 'cannot_mark_not_applicable');
  if (input.closure === 'waived' && !row.waivable) throw refuse('domain_rule_violated', 'not_waivable');
  if (input.closure === 'waived' && !canWaive(row.state, row.waivable)) throw refuse('domain_rule_violated', 'obligation_closed');
  const reason = reasonOf(input.reason);
  const updated = await update(ctx, row, { state: input.closure, closedReason: reason, closedAt: ctx.clock.now() });
  await recordAuditEvent(ctx, {
    action: input.closure === 'waived' ? 'obligations.obligation.waived' : 'obligations.obligation.not_applicable',
    subject: auditSubject(row),
    reason,
    changes: [{ table: obligationsObligation, id: row.id, fields: [obligationsObligation.state, obligationsObligation.closedReason] }],
  });
  return updated;
}

/** Records that an Obligation does not apply, with the reason (never silently). Only before anything was delivered. */
export const markNotApplicable = defineCommand('obligations.markNotApplicable', async (ctx, input: { obligationId: Id; reason: string }): Promise<ObligationChange> => {
  const row = await authorizeObligationWrite(ctx, input.obligationId, OBLIGATIONS_MANAGE);
  ctx.expectVersion(row.version);
  return changeOf(await writeClosure(ctx, row, { closure: 'not_applicable', reason: input.reason }));
});

/** Waives an Organization-defined Obligation, with the reason; a statutory duty is never waivable. */
export const waive = defineCommand('obligations.waive', async (ctx, input: { obligationId: Id; reason: string }): Promise<ObligationChange> => {
  const row = await authorizeObligationWrite(ctx, input.obligationId, OBLIGATIONS_MANAGE);
  ctx.expectVersion(row.version);
  return changeOf(await writeClosure(ctx, row, { closure: 'waived', reason: input.reason }));
});

/**
 * Decides about an Obligation whose trigger was reversed after it was delivered: `keep` (it still
 * stands, such as a filing that must now be excluded) or `lapse` (it no longer applies, with the
 * reason). Either clears the flag.
 */
export const decideReversed = defineCommand('obligations.decideReversed', async (ctx, input: { obligationId: Id; decision: 'keep' | 'lapse'; reason: string }): Promise<ObligationChange> => {
  const row = await authorizeObligationWrite(ctx, input.obligationId, OBLIGATIONS_MANAGE);
  ctx.expectVersion(row.version);
  if (!row.decisionNeeded) throw refuse('domain_rule_violated', 'no_decision_needed');
  const reason = reasonOf(input.reason);
  const updated = await update(ctx, row, input.decision === 'keep'
    ? { decisionNeeded: false }
    : { decisionNeeded: false, state: 'not_applicable', closedReason: reason, closedAt: ctx.clock.now() });
  await recordAuditEvent(ctx, {
    action: 'obligations.obligation.reversal_decided',
    subject: auditSubject(row),
    reason: `${input.decision}: ${reason}`,
    changes: [{ table: obligationsObligation, id: row.id, fields: [obligationsObligation.decisionNeeded, obligationsObligation.state] }],
  });
  return changeOf(updated);
});

/**
 * Starts the register of every active Legal Entity from the month of `from` (this month by
 * default): facts from then on open obligations, the recurring obligations up to next month are
 * opened, and the monthly Due Work keeps opening them. Idempotent; an Organization setting
 * (`huvela.obligations.configure`), run from the settings page once the definitions are reviewed.
 * Until then the DP calendar shows the recurring obligations from the definitions themselves.
 */
export const startObligationsCalendar = defineCommand('obligations.startCalendar', async (ctx, input: { from?: LocalDate | null }): Promise<{ opened: number }> => {
  requirePermission(ctx, OBLIGATIONS_CONFIGURE);
  return { opened: await startGeneration(ctx, { from: input.from ?? null }) };
});
