/**
 * The events the openings group publishes: ids and codes only, and none for a confidential Opening.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';

export const openingOpened = defineEventType('recruiting.opening.opened.v1', z.object({
  openingId: Id.schema,
  requisitionId: Id.schema,
  legalEntityId: Id.schema,
  unitId: Id.schema,
}));

export const openingClosed = defineEventType('recruiting.opening.closed.v1', z.object({
  openingId: Id.schema,
  requisitionId: Id.schema,
  legalEntityId: Id.schema,
  outcome: z.enum(['closed', 'cancelled']),
}));
