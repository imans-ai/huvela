/**
 * The events the requisitions group publishes: ids and codes only.
 * `recruiting.requisition.authorised.v1` is published for an approval and for a direct
 * authorisation alike, and again when an amendment takes effect.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';

const requisitionFacts = z.object({
  requisitionId: Id.schema,
  legalEntityId: Id.schema,
  unitId: Id.schema,
  revision: z.number().int(),
});

export const requisitionSubmitted = defineEventType('recruiting.requisition.submitted.v1', requisitionFacts);

export const requisitionAuthorised = defineEventType('recruiting.requisition.authorised.v1', requisitionFacts.extend({
  means: z.enum(['approval', 'direct']),
  slots: z.number().int(),
}));

export const requisitionAmended = defineEventType('recruiting.requisition.amended.v1', requisitionFacts.extend({
  material: z.boolean(),
}));

export const requisitionCancelled = defineEventType('recruiting.requisition.cancelled.v1', requisitionFacts);
