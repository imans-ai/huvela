/**
 * What the `leaves` group needs around an absence, in one place:
 *
 * - `leaveContext`: an absence with its Legal Entity, the entity's "today" and the relationship's
 *   first day.
 * - `retreatAbsence`: a benefit decision, a parental plan or a clinical link re-asks the pack and
 *   corrects the affected segments, through the absence core's own write path
 *   (`retreatForArea`).
 * - `confirmReported`: a certificate accepted for a worker's notice confirms the `reported`
 *   absence (`confirmForArea`; HR's own command is `confirmAbsence`).
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate, TimeZone } from '../../../kernel/time';
import { todayIn } from '../absences/kinds';
import type { PlannedSegment } from '../absences/ports';
import { type AbsenceRow, findAbsence, lockRelationship } from '../absences/rows';
import { confirmForArea, retreatForArea } from '../absences/system-writes';
import { notFound, refuse } from './errors';

export type { AbsenceRow };

/** An absence with what a leave command needs around it. */
export interface LeaveContext {
  readonly absence: AbsenceRow;
  readonly entity: { readonly id: Id; readonly country: string; readonly timeZone: TimeZone; readonly packData: Readonly<Record<string, unknown>> };
  readonly today: LocalDate;
  readonly relationshipStart: LocalDate;
}

/** The reasons the group writes on segments it re-treats: copy keys the absence history translates. */
export const REASONS = {
  benefitFacts: 'huvela.time_off.leaves.reasons.benefit_facts',
  parentalPlan: 'huvela.time_off.leaves.reasons.parental_plan',
  continuation: 'huvela.time_off.leaves.reasons.continuation',
} as const;

export const SICKNESS = ['sickness', 'work_accident'] as const;
export const isSickness = (category: string): boolean => (SICKNESS as readonly string[]).includes(category);

/** The absence (locked when asked), its Legal Entity and the entity's today. A cancelled or dismissed one is refused unless `open: false`. */
export async function leaveContext(ctx: OperationContext, absenceId: Id, options: { lock?: boolean; open?: boolean } = {}): Promise<LeaveContext> {
  let absence = await findAbsence(ctx, absenceId);
  if (options.lock) {
    await lockRelationship(ctx, absence.relationshipId);
    absence = await findAbsence(ctx, absenceId, { lock: true });
  }
  if (options.open !== false && (absence.state === 'cancelled' || absence.state === 'dismissed')) throw refuse('domain_rule_violated', 'absence_closed');
  const entity = await getLegalEntity(ctx, { id: absence.legalEntityId });
  const facts = await people(ctx).employment(ctx, { relationshipId: absence.relationshipId });
  if (!facts) throw notFound('time_off_absence');
  return {
    absence,
    entity: { id: entity.id, country: entity.country, timeZone: entity.timeZone, packData: entity.packData },
    today: todayIn(ctx, entity.timeZone),
    relationshipStart: facts.start,
  };
}

/** Makes the absence's segments the planned stretches, as a Correction; returns whether anything changed. */
export async function retreatAbsence(ctx: CommandContext, context: LeaveContext, planned: readonly PlannedSegment[], reason: string): Promise<boolean> {
  return retreatForArea(ctx, { absenceId: context.absence.id, segments: planned, reason });
}

/** Confirms a `reported` absence (its certificate was accepted); a confirmed one is left as it is. */
export async function confirmReported(ctx: CommandContext, context: LeaveContext): Promise<void> {
  await confirmForArea(ctx, { absenceId: context.absence.id });
}

/** The absence's last day for counting: its end, or its expected end, or `null` while both are open. */
export const lastDayOf = (absence: Pick<AbsenceRow, 'endsOn' | 'expectedEnd'>): LocalDate | null => absence.endsOn ?? absence.expectedEnd ?? null;
