/**
 * Time off after a termination: the reactions to the people area's Movement events. Each is
 * idempotent: a replay finds nothing left to do, and a Termination Effect is kept once per Movement
 * and subject.
 *
 * - `afterTermination`: an applied `termination` Movement takes effect the day after the last day,
 *   so the last day is the event's effective date less one. Requests still waiting whose periods
 *   reach past it are withdrawn (their reservations released, their cases cancelled); approved
 *   requests wholly after it are cancelled; live absences that start after it are cancelled, and
 *   one that straddles it is ended on it; the ledger follows each, so their days go back to the
 *   lots. Their open Formalities become not applicable through the Formalities' own reaction. An
 *   absence that reaches into a closed period of any owner is left as it is and kept as `blocked`,
 *   for HR to change by hand.
 * - `afterTerminationUndone`: a cancelled termination (`people.movement.cancelled.v1`) or an
 *   applied reinstatement restores nothing by itself; what the termination did becomes
 *   `restorable` and appears on HR's worklist (`./worklist.ts`). What it could not do is moot and
 *   is dismissed.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { cancelCase } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import { HuvelaError } from '../../../../kernel/errors';
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { LocalDate } from '../../../../kernel/time';
import { followAbsence } from '../../entitlements/adjustments/follow';
import { release } from '../../entitlements/reservations';
import { releaseProgrammingAtTermination } from '../../programming/programming';
import { requestCancelled, requestWithdrawn } from '../../requests/events';
import { requestKind } from '../../requests/kinds';
import { timeOffRequest, timeOffRequestPeriod } from '../../requests/schema';
import { LIVE_STATES } from '../rows';
import { timeOffAbsence } from '../schema';
import { cancelForArea, truncateForArea } from '../system-writes';
import { terminationEffectKind } from './kinds';
import { type TerminationAction, type TerminationEffectState, type TerminationSubject, timeOffTerminationEffect } from './schema';

/** The copy key every write of the reaction names as its reason. */
export const TERMINATED = 'huvela.time_off_changes.end_reasons.terminated';
const UNDONE = 'huvela.time_off_changes.end_reasons.termination_undone';

const E = timeOffTerminationEffect;

/** What the reaction reads of an applied termination Movement. */
export interface AppliedTermination {
  readonly movementId: Id;
  readonly relationshipId: Id;
  /** The day after the last day. */
  readonly effectiveDate: LocalDate;
}

interface EffectInput {
  readonly movementId: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly subjectKind: TerminationSubject;
  readonly subjectId: Id;
  readonly action: TerminationAction;
  readonly state: 'applied' | 'blocked';
  readonly lastDay: LocalDate;
  readonly previousStartsOn: LocalDate;
  readonly previousEndsOn: LocalDate | null;
  readonly typeCode: string | null;
}

const effectSubject = (row: { id: Id; personId: Id; legalEntityId: Id; relationshipId: Id }) => ({
  kind: terminationEffectKind,
  id: row.id,
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  employmentRelationshipId: row.relationshipId,
});

async function remember(ctx: CommandContext, input: EffectInput): Promise<void> {
  const [row] = await ctx.tx.insert(E).values({ ...input, organizationId: ctx.organization.id })
    .onConflictDoNothing({ target: [E.organizationId, E.movementId, E.subjectId] })
    .returning();
  if (!row) return;
  await recordAuditEvent(ctx, {
    action: `time-off.termination_effect.${input.state === 'blocked' ? 'blocked' : 'recorded'}`,
    subject: effectSubject(row),
    reason: TERMINATED,
    changes: [{ table: E, id: row.id, fields: [E.action, E.state, E.lastDay, E.previousStartsOn, E.previousEndsOn] }],
  });
}

const requestSubject = (row: typeof timeOffRequest.$inferSelect) => ({ kind: requestKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId });

/** Withdraws what still waits past the last day, and closes approved requests wholly after it. */
async function settleRequests(ctx: CommandContext, movement: AppliedTermination, lastDay: LocalDate): Promise<void> {
  const rows = await ctx.tx.select().from(timeOffRequest)
    .where(and(
      eq(timeOffRequest.organizationId, ctx.organization.id),
      eq(timeOffRequest.relationshipId, movement.relationshipId),
      inArray(timeOffRequest.state, ['draft', 'pending', 'returned', 'approved']),
    ))
    .for('update');
  if (rows.length === 0) return;
  const periods = await ctx.tx.select().from(timeOffRequestPeriod)
    .where(and(eq(timeOffRequestPeriod.organizationId, ctx.organization.id), inArray(timeOffRequestPeriod.requestId, rows.map(row => row.id))))
    .orderBy(asc(timeOffRequestPeriod.startsOn));
  for (const row of rows) {
    const own = periods.filter(period => period.requestId === row.id);
    const first = own[0];
    if (!first) continue;
    const startsOn = first.startsOn;
    const endsOn = own.reduce((end, period) => LocalDate.max(end, period.endsOn), first.endsOn);
    const waiting = row.state !== 'approved';
    if (waiting ? endsOn <= lastDay : startsOn <= lastDay) continue;
    const next = waiting ? 'withdrawn' : 'cancelled';
    await ctx.tx.update(timeOffRequest)
      .set({ state: next, resolvedAt: ctx.clock.now(), endReason: TERMINATED, version: row.version + 1 })
      .where(and(eq(timeOffRequest.organizationId, ctx.organization.id), eq(timeOffRequest.id, row.id)));
    await release(ctx, { requestId: row.id, silent: true });
    if (row.state === 'pending' && row.approvalCaseId) await cancelCase(ctx, { caseId: row.approvalCaseId, reason: 'time-off.request.terminated' });
    await recordAuditEvent(ctx, {
      action: `time-off.request.${next}`,
      subject: requestSubject(row),
      reason: TERMINATED,
      changes: [{ table: timeOffRequest, id: row.id, fields: [{ column: timeOffRequest.state, from: row.state, to: next }, timeOffRequest.endReason] }],
    });
    const base = { requestId: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, startsOn, endsOn };
    if (waiting) {
      await publish(ctx, requestWithdrawn, { subject: { kind: requestKind, id: row.id }, legalEntityId: row.legalEntityId, data: base });
      await remember(ctx, {
        movementId: movement.movementId,
        relationshipId: row.relationshipId,
        personId: row.personId,
        legalEntityId: row.legalEntityId,
        subjectKind: 'request',
        subjectId: row.id,
        action: 'withdrawn',
        state: 'applied',
        lastDay,
        previousStartsOn: startsOn,
        previousEndsOn: endsOn,
        typeCode: null,
      });
    }
    else {
      // Its Absences are cancelled below, each kept as an effect HR may restore.
      await publish(ctx, requestCancelled, { subject: { kind: requestKind, id: row.id }, legalEntityId: row.legalEntityId, data: { ...base, absenceIds: [...row.absenceIds] } });
    }
  }
}

/** Cancels or ends on the last day the live absences that pass it; keeps what it did, or could not do. */
async function settleAbsences(ctx: CommandContext, movement: AppliedTermination, lastDay: LocalDate): Promise<void> {
  const rows = await ctx.tx.select().from(timeOffAbsence)
    .where(and(
      eq(timeOffAbsence.organizationId, ctx.organization.id),
      eq(timeOffAbsence.relationshipId, movement.relationshipId),
      inArray(timeOffAbsence.state, [...LIVE_STATES]),
    ))
    .orderBy(asc(timeOffAbsence.startsOn));
  for (const row of rows) {
    if (row.endsOn !== null && row.endsOn <= lastDay) continue;
    const action: TerminationAction = row.startsOn > lastDay ? 'cancelled' : 'truncated';
    let state: 'applied' | 'blocked' = 'applied';
    try {
      const written = action === 'cancelled'
        ? await cancelForArea(ctx, { absenceId: row.id, reason: TERMINATED })
        : await truncateForArea(ctx, { absenceId: row.id, lastDay, reason: TERMINATED });
      if (!written) continue;
      await followAbsence(ctx, { absenceId: row.id, reason: TERMINATED });
    }
    catch (error) {
      // A closed period of some owner: refused before anything was written; HR changes it with the preview.
      if (!(error instanceof HuvelaError) || error.code !== 'domain_rule_violated') throw error;
      state = 'blocked';
    }
    await remember(ctx, {
      movementId: movement.movementId,
      relationshipId: row.relationshipId,
      personId: row.personId,
      legalEntityId: row.legalEntityId,
      subjectKind: 'absence',
      subjectId: row.id,
      action,
      state,
      lastDay,
      previousStartsOn: row.startsOn,
      previousEndsOn: row.endsOn,
      typeCode: row.typeCode,
    });
  }
}

/** The reaction to an applied termination Movement. */
export async function afterTermination(ctx: CommandContext, movement: AppliedTermination): Promise<void> {
  const lastDay = LocalDate.addDays(LocalDate.parse(movement.effectiveDate), -1);
  await settleRequests(ctx, movement, lastDay);
  await settleAbsences(ctx, movement, lastDay);
  await releaseProgrammingAtTermination(ctx, movement.relationshipId, lastDay);
}

/**
 * The reaction to a termination that no longer stands: its Movement cancelled (`movementId`), or
 * the relationship reinstated (every effect of the relationship still applied).
 */
export async function afterTerminationUndone(ctx: CommandContext, input: { relationshipId: Id; movementId?: Id | null }): Promise<void> {
  const rows = await ctx.tx.select().from(E)
    .where(and(
      eq(E.organizationId, ctx.organization.id),
      eq(E.relationshipId, input.relationshipId),
      inArray(E.state, ['applied', 'blocked']),
      ...(input.movementId ? [eq(E.movementId, input.movementId)] : []),
    ))
    .for('update');
  for (const row of rows) {
    const next: TerminationEffectState = row.state === 'applied' ? 'restorable' : 'dismissed';
    await ctx.tx.update(E)
      .set({ state: next, version: row.version + 1, ...(next === 'dismissed' ? { decidedAt: ctx.clock.now(), decisionReason: UNDONE } : {}) })
      .where(and(eq(E.organizationId, ctx.organization.id), eq(E.id, row.id)));
    await recordAuditEvent(ctx, {
      action: `time-off.termination_effect.${next}`,
      subject: effectSubject(row),
      reason: UNDONE,
      changes: [{ table: E, id: row.id, fields: [{ column: E.state, from: row.state, to: next }] }],
    });
  }
}
