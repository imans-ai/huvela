/**
 * Benefit and Return Cases.
 *
 * - `recordBenefitStep`: HR records the next step of an absence's Benefit Case (requested, under
 *   review, granted, denied with the outcome HR chooses among the pack's, appealed, ceased). A
 *   decision re-asks the pack and writes a Correction of the provisional stretch, which raises
 *   Period Impacts where owners pinned it. A ceased accident benefit proposes the accident Protection
 *   Fact. A ceased or denied benefit with no fitness answer (or `unfit`) opens a Return Case.
 * - `openReturnCase`, `updateReturnCase`: the gap after a discharge, never a state with no payer:
 *   the stretch stays provisional with payer `pending` and the case stays on the agenda until decided.
 *
 * No Approval Case: benefit decisions and returns are HR's records.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import type { UploadedFile } from '../../../kernel/documents';
import { storeDocument } from '../../../kernel/documents';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { type LeaveContext, isSickness, leaveContext } from './core';
import { type ReturnCaseReason, type ReturnCaseState, canMoveBenefit, inclusiveDays, needsReturnCase } from './domain/vocabulary';
import { notFound, refuse } from './errors';
import { returnCaseOpened } from './events';
import { MANAGE, benefitCaseKind, returnCaseKind } from './kinds';
import { leaveUpdateType } from './notices';
import type { BenefitState, DenialOutcome, FitnessAnswer } from './ports';
import { proposeProtection } from './protection';
import { fitnessForReturn } from './return-check';
import { type BenefitCaseRow, type ReturnCaseRow, timeOffBenefitCase, timeOffReturnCase } from './schema';
import { announceBenefitCase, syncSicknessCase } from './sickness';

export interface BenefitStepInput {
  readonly benefitCaseId: Id;
  readonly state: BenefitState;
  readonly protocol?: string | null;
  readonly requestedOn?: LocalDate | null;
  readonly decidedOn?: LocalDate | null;
  readonly grantedFrom?: LocalDate | null;
  readonly grantedUntil?: LocalDate | null;
  readonly ceasedOn?: LocalDate | null;
  /** For a denial: how the stretch after the employer's days is settled. */
  readonly denialOutcome?: DenialOutcome | null;
  readonly note?: string | null;
  /** The decision letter or the request receipt. */
  readonly evidence?: UploadedFile | null;
}

export interface BenefitCaseResult {
  readonly id: Id;
  readonly state: BenefitState;
  readonly returnCaseId: Id | null;
  readonly version: number;
}

const date = (value: LocalDate | null | undefined): LocalDate | null => (value ? LocalDate.parse(value) : null);

const subjectOf = (row: Pick<BenefitCaseRow, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) => ({
  kind: benefitCaseKind,
  id: row.id,
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  employmentRelationshipId: row.relationshipId,
});

async function lockBenefitCase(ctx: CommandContext, id: Id): Promise<BenefitCaseRow> {
  const [row] = await ctx.tx.select().from(timeOffBenefitCase)
    .where(and(eq(timeOffBenefitCase.organizationId, ctx.organization.id), eq(timeOffBenefitCase.id, id)));
  if (!row) throw notFound('time_off_benefit_case');
  return row;
}

async function authorizeCase(ctx: CommandContext, context: LeaveContext): Promise<void> {
  await authorize(ctx, {
    capability: MANAGE,
    subject: { personId: context.absence.personId, relationshipId: context.absence.relationshipId, legalEntityId: context.absence.legalEntityId },
    classes: ['time', 'health_occupational'],
  });
}

/** What a step must carry: the dates a decision needs, checked against each other. */
function stepValues(row: BenefitCaseRow, input: BenefitStepInput, today: LocalDate): Partial<typeof timeOffBenefitCase.$inferInsert> {
  const values: Partial<typeof timeOffBenefitCase.$inferInsert> = { state: input.state };
  if (input.protocol !== undefined) values.protocol = input.protocol?.trim().slice(0, 80) || null;
  if (input.note !== undefined) values.note = input.note?.trim().slice(0, 1000) || null;
  if (input.state === 'requested') values.requestedOn = date(input.requestedOn) ?? today;
  if (input.state === 'granted' || input.state === 'denied') {
    const decidedOn = date(input.decidedOn);
    if (decidedOn === null) throw refuse('invalid_input', 'decided_on_required', ['decidedOn']);
    values.decidedOn = decidedOn;
  }
  if (input.state === 'granted') {
    values.grantedFrom = date(input.grantedFrom) ?? row.dueFrom;
    values.grantedUntil = date(input.grantedUntil);
    if (values.grantedFrom === null) throw refuse('invalid_input', 'granted_from_required', ['grantedFrom']);
    if (values.grantedUntil && values.grantedUntil < values.grantedFrom) throw refuse('invalid_input', 'granted_until_order', ['grantedUntil']);
  }
  if (input.state === 'denied') values.denialOutcome = input.denialOutcome ?? null;
  if (input.state === 'ceased') {
    const ceasedOn = date(input.ceasedOn);
    if (ceasedOn === null) throw refuse('invalid_input', 'ceased_on_required', ['ceasedOn']);
    if (row.grantedFrom !== null && ceasedOn < row.grantedFrom) throw refuse('invalid_input', 'ceased_before_grant', ['ceasedOn']);
    values.ceasedOn = ceasedOn;
  }
  if (input.state === 'to_request') {
    values.decidedOn = null;
    values.denialOutcome = null;
  }
  return values;
}

/**
 * Applies a step to a Benefit Case: the values, the audit, the re-treatment of the absence, the
 * Return Case and the accident protection that follow, the neutral notice. Access and the version
 * are the caller's (`recordBenefitStep`; the demo, which runs without a Grant).
 */
export async function applyBenefitStep(ctx: CommandContext, context: LeaveContext, row: BenefitCaseRow, input: BenefitStepInput): Promise<BenefitCaseResult> {
  const sameState = row.state === input.state;
  if (!sameState && !canMoveBenefit(row.state, input.state)) throw refuse('domain_rule_violated', 'benefit_step', ['state'], { from: row.state, to: input.state });
  const values = stepValues(row, input, context.today);
  if (input.evidence) {
    const stored = await storeDocument(ctx, {
      type: 'other',
      personId: row.personId,
      relationshipId: row.relationshipId,
      legalEntityId: row.legalEntityId,
      dataClass: 'health_occupational',
      file: input.evidence,
    });
    values.evidenceDocumentId = stored.id;
  }
  const [updated] = await ctx.tx.update(timeOffBenefitCase).set({ ...values, version: row.version + 1 })
    .where(eq(timeOffBenefitCase.id, row.id)).returning();
  const benefit = updated!;
  await recordAuditEvent(ctx, {
    action: `time-off.benefit_case.${input.state}`,
    subject: subjectOf(benefit),
    changes: [{ table: timeOffBenefitCase, id: benefit.id, fields: [timeOffBenefitCase.state, timeOffBenefitCase.protocol, timeOffBenefitCase.requestedOn, timeOffBenefitCase.decidedOn, timeOffBenefitCase.grantedFrom, timeOffBenefitCase.ceasedOn, timeOffBenefitCase.denialOutcome] }],
  });
  await announceBenefitCase(ctx, benefit);
  await syncSicknessCase(ctx, context);

  let returnCaseId: Id | null = null;
  if (benefit.state === 'ceased' || benefit.state === 'denied') {
    const fitness = await fitnessOf(ctx, context);
    if (needsReturnCase(benefit.state, fitness)) {
      const opened = await openReturnCaseFor(ctx, context, { reason: benefit.state === 'ceased' ? 'benefit_ceased' : 'benefit_denied', fitness, note: null });
      returnCaseId = opened.id;
    }
  }
  if (benefit.state === 'ceased' && benefit.ceasedOn !== null && context.absence.category === 'work_accident') {
    const from = benefit.grantedFrom ?? benefit.dueFrom ?? context.absence.startsOn;
    await proposeProtection(ctx, context, { kind: 'accident_benefit_ceased', ceasedOn: benefit.ceasedOn, benefitDays: inclusiveDays(from, benefit.ceasedOn) });
  }
  if (benefit.state === 'granted' || benefit.state === 'denied' || benefit.state === 'ceased') {
    await emit(ctx, {
      type: leaveUpdateType,
      recipients: [{ personId: benefit.personId }],
      subject: { kind: benefitCaseKind, id: benefit.id, personId: benefit.personId, relationshipId: benefit.relationshipId, legalEntityId: benefit.legalEntityId },
      key: `benefit-step:${benefit.id}:${benefit.version}`,
    });
  }
  return { id: benefit.id, state: benefit.state, returnCaseId, version: benefit.version };
}

/** Records the next step of a Benefit Case (send its version) and re-treats the absence. */
export const recordBenefitStep = defineCommand('time-off.recordBenefitStep', async (ctx, input: BenefitStepInput): Promise<BenefitCaseResult> => {
  const peek = await lockBenefitCase(ctx, input.benefitCaseId);
  const context = await leaveContext(ctx, peek.absenceId, { lock: true, open: false });
  const row = await lockBenefitCase(ctx, input.benefitCaseId);
  ctx.expectVersion(row.version);
  await authorizeCase(ctx, context);
  return applyBenefitStep(ctx, context, row, input);
});

/** Occupational health's answer about the return (`./return-check.ts`). */
function fitnessOf(ctx: CommandContext, context: LeaveContext): Promise<FitnessAnswer> {
  return fitnessForReturn(ctx, context.absence);
}

async function openReturnCaseFor(ctx: CommandContext, context: LeaveContext, input: { reason: ReturnCaseReason; fitness: FitnessAnswer; note: string | null }): Promise<ReturnCaseRow> {
  const { absence } = context;
  const [existing] = await ctx.tx.select().from(timeOffReturnCase).where(and(
    eq(timeOffReturnCase.organizationId, ctx.organization.id),
    eq(timeOffReturnCase.absenceId, absence.id),
    inArray(timeOffReturnCase.state, ['open', 'readaptation', 'appeal']),
  ));
  if (existing) return existing;
  const [row] = await ctx.tx.insert(timeOffReturnCase).values({
    organizationId: ctx.organization.id,
    personId: absence.personId,
    relationshipId: absence.relationshipId,
    legalEntityId: absence.legalEntityId,
    absenceId: absence.id,
    state: 'open',
    reason: input.reason,
    fitness: input.fitness,
    openedOn: context.today,
    note: input.note,
  }).returning();
  const created = row!;
  await recordAuditEvent(ctx, {
    action: 'time-off.return_case.opened',
    subject: { kind: returnCaseKind, id: created.id, personId: created.personId, legalEntityId: created.legalEntityId, employmentRelationshipId: created.relationshipId },
    changes: [{ table: timeOffReturnCase, id: created.id, fields: [timeOffReturnCase.state, timeOffReturnCase.reason, timeOffReturnCase.fitness] }],
  });
  await publish(ctx, returnCaseOpened, {
    subject: { kind: returnCaseKind, id: created.id },
    legalEntityId: created.legalEntityId,
    data: { returnCaseId: created.id, absenceId: absence.id, relationshipId: absence.relationshipId, legalEntityId: absence.legalEntityId },
  });
  return created;
}

export interface OpenReturnCaseInput {
  readonly absenceId: Id;
  readonly reason: ReturnCaseReason;
  readonly fitness?: FitnessAnswer | null;
  readonly note?: string | null;
}

/** HR opens a Return Case by hand (an unfit exam after a discharge the benefit case did not record). */
export const openReturnCase = defineCommand('time-off.openReturnCase', async (ctx, input: OpenReturnCaseInput): Promise<{ id: Id; version: number }> => {
  const context = await leaveContext(ctx, input.absenceId, { lock: true, open: false });
  await authorizeCase(ctx, context);
  if (!isSickness(context.absence.category) && context.absence.category !== 'parental') throw refuse('invalid_input', 'no_return_case', ['absenceId']);
  const fitness = input.fitness ?? await fitnessOf(ctx, context);
  const row = await openReturnCaseFor(ctx, context, { reason: input.reason, fitness, note: input.note?.trim().slice(0, 1000) || null });
  return { id: row.id, version: row.version };
});

export interface UpdateReturnCaseInput {
  readonly returnCaseId: Id;
  readonly state: ReturnCaseState;
  readonly fitness?: FitnessAnswer | null;
  readonly decidedOn?: LocalDate | null;
  readonly note?: string | null;
}

/** Moves a Return Case (send its version): readaptation, appeal, returned or a legal decision. */
export const updateReturnCase = defineCommand('time-off.updateReturnCase', async (ctx, input: UpdateReturnCaseInput): Promise<{ id: Id; state: ReturnCaseState; version: number }> => {
  const [peek] = await ctx.tx.select().from(timeOffReturnCase)
    .where(and(eq(timeOffReturnCase.organizationId, ctx.organization.id), eq(timeOffReturnCase.id, input.returnCaseId)));
  if (!peek) throw notFound('time_off_return_case');
  const context = await leaveContext(ctx, peek.absenceId, { lock: true, open: false });
  const [row] = await ctx.tx.select().from(timeOffReturnCase).where(eq(timeOffReturnCase.id, peek.id)).for('update');
  ctx.expectVersion(row!.version);
  await authorizeCase(ctx, context);
  if (row!.state === 'returned' || row!.state === 'legal_decision') throw refuse('domain_rule_violated', 'return_case_closed');
  const closing = input.state === 'returned' || input.state === 'legal_decision';
  const decidedOn = date(input.decidedOn) ?? (closing ? context.today : null);
  const [updated] = await ctx.tx.update(timeOffReturnCase).set({
    state: input.state,
    ...(input.fitness ? { fitness: input.fitness } : {}),
    ...(closing ? { decidedOn } : {}),
    ...(input.note !== undefined ? { note: input.note?.trim().slice(0, 1000) || null } : {}),
    version: row!.version + 1,
  }).where(eq(timeOffReturnCase.id, row!.id)).returning();
  await recordAuditEvent(ctx, {
    action: `time-off.return_case.${input.state}`,
    subject: { kind: returnCaseKind, id: row!.id, personId: row!.personId, legalEntityId: row!.legalEntityId, employmentRelationshipId: row!.relationshipId },
    changes: [{ table: timeOffReturnCase, id: row!.id, fields: [timeOffReturnCase.state, timeOffReturnCase.fitness, timeOffReturnCase.decidedOn, timeOffReturnCase.note] }],
  });
  return { id: updated!.id, state: updated!.state, version: updated!.version };
});
