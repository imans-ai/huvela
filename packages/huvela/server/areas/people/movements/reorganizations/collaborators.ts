/**
 * What a Reorganization asks of two other groups of the area, in one place:
 *
 * - `movements/engine`: cancelling an applied Movement whose date has not come (its future rows are
 *   cancelled), for a plan cancelled before its date.
 * - `management`: appointing a Unit Head from a date, and cancelling an appointment the plan made
 *   (ending it the day before its first day cancels it).
 */
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { appointHead, endAppointment } from '../../management';
import type { MovementRow } from '../../relationships/core/movements';
import { cancelMovement } from '../engine';

/** Cancels an applied future Movement of the plan's batch (the engine's `cancelMovement`). */
export async function cancelPlanMovement(ctx: CommandContext, movement: MovementRow, reason: string): Promise<void> {
  await cancelMovement(ctx, { movementId: movement.id, reason }, { expectedVersion: movement.version });
}

/** Appoints a unit's head from the plan's date (management's `appointHead`); returns the appointment's id. */
export async function appointPlanHead(ctx: CommandContext, input: { unitId: Id; relationshipId: Id; from: LocalDate }): Promise<Id> {
  const result = await appointHead(ctx, { unitId: input.unitId, relationshipId: input.relationshipId, from: input.from });
  return result.appointment.id;
}

/** Cancels a head appointment the plan made, which has not started yet. */
export async function cancelPlanAppointment(ctx: CommandContext, input: { appointmentId: Id; on: LocalDate; reason: string }): Promise<void> {
  await endAppointment(ctx, { appointmentId: input.appointmentId, lastDay: LocalDate.addDays(input.on, -1), reason: input.reason });
}
