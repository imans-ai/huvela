/**
 * The event the group publishes: a lot was created, forfeited, expired or adjusted. Data holds
 * references and codes only, never a quantity or a type: readers ask `balances` for the rest.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';

export const ENTITLEMENT_CHANGES = ['created', 'posted', 'expired', 'forfeited', 'reconciled', 'opened'] as const;

export const entitlementChanged = defineEventType('time-off.entitlement.changed.v1', z.object({
  relationshipId: Id.schema,
  legalEntityId: Id.schema,
  lotId: Id.schema,
  change: z.enum(ENTITLEMENT_CHANGES),
  effectiveOn: LocalDate.schema,
}));
