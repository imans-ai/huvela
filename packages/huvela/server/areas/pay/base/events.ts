/**
 * The events the group publishes. Data holds references, dates and codes only, never an amount. Pay
 * subscribers use `pay.basePay.changed.v1` rather than `people.movement.applied.v1`: it also covers
 * Import Runs.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';

/** Base pay changed for a relationship from a date, by a Movement or an Import Run. */
export const basePayChanged = defineEventType('pay.basePay.changed.v1', z.object({
  relationshipId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
  movementId: Id.schema.nullable(),
  importRunId: Id.schema.nullable(),
  effectiveDate: LocalDate.schema,
  /** `change`: a new value from the date; `correction`: what was recorded was wrong; `cancellation`: a change that had not taken effect was withdrawn. */
  kind: z.enum(['change', 'correction', 'cancellation']),
}));

/** A Pay Schedule was created or changed. */
export const payScheduleSaved = defineEventType('pay.paySchedule.saved.v1', z.object({
  payScheduleId: Id.schema,
  legalEntityId: Id.schema,
}));
