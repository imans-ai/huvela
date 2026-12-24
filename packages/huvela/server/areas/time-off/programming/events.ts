/**
 * The group's outbox events: references only, never a type, a reason or an amount. They wake
 * payroll and the agenda; the facts are read through `payrollFacts` and the programming reads.
 *
 * - `time-off.vacation.programmed.v1`: a programming was confirmed (`late` when days pass the deadline).
 * - `time-off.vacation.cancelled.v1`: a confirmed programming was cancelled.
 * - `time-off.thirteenthAdvance.elected.v1`: the 13th-advance election of a year was made or withdrawn.
 */
import { z } from 'zod';
import { defineEventType } from '../../../kernel/outbox';
import { Id } from '../../../kernel/ids';

export const vacationProgrammed = defineEventType('time-off.vacation.programmed.v1', z.object({
  programmingId: Id.schema,
  relationshipId: Id.schema,
  lotId: Id.schema.nullable(),
  late: z.boolean(),
}));

export const vacationCancelled = defineEventType('time-off.vacation.cancelled.v1', z.object({
  programmingId: Id.schema,
  relationshipId: Id.schema,
}));

export const thirteenthAdvanceElected = defineEventType('time-off.thirteenthAdvance.elected.v1', z.object({
  electionId: Id.schema,
  relationshipId: Id.schema,
  year: z.number().int(),
  state: z.enum(['requested', 'withdrawn']),
}));
