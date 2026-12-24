/**
 * The events the group publishes: references only, never a type, a reason or a quantity. `resolved`
 * carries the outcome; a cancellation of an approved request is its own event, since the Absences
 * it wrote were cancelled with it.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';

const base = {
  requestId: Id.schema,
  relationshipId: Id.schema,
  legalEntityId: Id.schema,
  startsOn: LocalDate.schema,
  endsOn: LocalDate.schema,
};

export const requestSubmitted = defineEventType('time-off.request.submitted.v1', z.object({ ...base, revision: z.number().int() }));

export const requestResolved = defineEventType('time-off.request.resolved.v1', z.object({
  ...base,
  outcome: z.enum(['approved', 'rejected', 'returned', 'withdrawn']),
  absenceIds: z.array(Id.schema),
}));

export const requestWithdrawn = defineEventType('time-off.request.withdrawn.v1', z.object(base));

export const requestCancelled = defineEventType('time-off.request.cancelled.v1', z.object({ ...base, absenceIds: z.array(Id.schema) }));
