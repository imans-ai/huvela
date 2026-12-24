/**
 * Outbox events of the `treatment` group, references only. The `results` group marks the day dirty
 * from the first two.
 *
 * - `worktime.treatment.applied.v1`: a Treatment Request or a bulk Justification took effect on a day.
 * - `worktime.declaredTime.applied.v1`: a Declared Time took effect.
 * - `worktime.contest.resolved.v1`: HR answered a Contest.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { CONTEST_STATES } from './schema';

export const treatmentApplied = defineEventType('worktime.treatment.applied.v1', z.object({
  requestId: Id.schema.nullable(),
  relationshipId: Id.schema,
  operationalDay: LocalDate.schema,
}));

export const declaredTimeApplied = defineEventType('worktime.declaredTime.applied.v1', z.object({
  declaredTimeId: Id.schema,
  relationshipId: Id.schema,
  operationalDay: LocalDate.schema,
}));

export const contestResolved = defineEventType('worktime.contest.resolved.v1', z.object({
  contestId: Id.schema,
  relationshipId: Id.schema,
  outcome: z.enum(CONTEST_STATES),
}));
