/**
 * The events the group publishes. References, codes and dates only. No event is published per
 * opened Obligation and none for "overdue", which is computed when read.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';

/** An Obligation was fulfilled: its evidence met its definition. */
export const obligationFulfilled = defineEventType('obligations.obligation.fulfilled.v1', z.object({
  obligationId: Id.schema,
  legalEntityId: Id.schema,
  definitionCode: z.string(),
  factReference: z.string().optional(),
  relationshipId: Id.schema.nullable(),
  fulfilledOn: LocalDate.schema,
}));
