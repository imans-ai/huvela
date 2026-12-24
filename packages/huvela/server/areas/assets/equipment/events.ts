/**
 * The events the equipment group publishes. Data holds references and codes only, never a note, an
 * account or a description. Payroll subscribes to `assets.charge.referred.v1` and decides; nothing
 * here computes an amount (ADR 0083).
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { CONDITIONS, HOLDER_KINDS, OCCURRENCE_KINDS, RETURN_REASONS } from './domain/model';

/** Items were delivered to a holder: one Delivery and its Custodies. */
export const deliveryRecorded = defineEventType('assets.delivery.recorded.v1', z.object({
  deliveryId: Id.schema,
  holderKind: z.enum(HOLDER_KINDS),
  relationshipId: Id.schema.nullable(),
  workLocationId: Id.schema.nullable(),
  custodyIds: z.array(Id.schema),
  termRequestId: Id.schema.nullable(),
}));

/** A Custody closed: the item came back, was carried over, replaced or written off. */
export const returnRecorded = defineEventType('assets.return.recorded.v1', z.object({
  returnId: Id.schema,
  custodyId: Id.schema,
  relationshipId: Id.schema.nullable(),
  condition: z.enum(CONDITIONS).nullable(),
  reason: z.enum(RETURN_REASONS),
  custodyClosed: z.boolean(),
}));

/** Something happened to an item under Custody. */
export const occurrenceOpened = defineEventType('assets.occurrence.opened.v1', z.object({
  occurrenceId: Id.schema,
  custodyId: Id.schema,
  relationshipId: Id.schema.nullable(),
  kind: z.enum(OCCURRENCE_KINDS),
}));

/** A person referred a possible charge to payroll, with the worker's account; payroll decides (ADR 0083). */
export const chargeReferred = defineEventType('assets.charge.referred.v1', z.object({
  referralId: Id.schema,
  occurrenceId: Id.schema,
  relationshipId: Id.schema,
  legalEntityId: Id.schema,
}));
