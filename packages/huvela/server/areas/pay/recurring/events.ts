/**
 * The events of the `recurring`, `authorisations`, `accounts` and `tax` groups. Data holds
 * references, dates and codes only, never an amount, a bank detail or a court order's content.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';

/** A Recurring Pay Element started, changed or ended from a date. */
export const recurringChanged = defineEventType('pay.recurring.changed.v1', z.object({
  recurringId: Id.schema,
  relationshipId: Id.schema,
  elementId: Id.schema,
  effectiveDate: LocalDate.schema,
  change: z.enum(['started', 'changed', 'ended']),
  movementId: Id.schema.nullable(),
}));

/** A Deduction Authorisation was recorded, revoked or stopped by an opposition. */
export const authorisationChanged = defineEventType('pay.authorisation.changed.v1', z.object({
  authorisationId: Id.schema,
  relationshipId: Id.schema,
  state: z.enum(['active', 'revoked', 'opposed']),
  effectiveDate: LocalDate.schema,
}));

/** A relationship's Payment Destination changed from a date (a decided request). */
export const destinationChanged = defineEventType('pay.destination.changed.v1', z.object({
  relationshipId: Id.schema,
  requestId: Id.schema,
  effectiveDate: LocalDate.schema,
}));

/** A Pay Declaration was recorded for a period. */
export const declarationRecorded = defineEventType('pay.declaration.recorded.v1', z.object({
  declarationId: Id.schema,
  relationshipId: Id.schema,
  periodStart: LocalDate.schema,
}));
