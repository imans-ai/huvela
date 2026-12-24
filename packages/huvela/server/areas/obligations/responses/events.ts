/**
 * The events the group publishes: a filing's authority axis moved by a recorded response.
 * References and codes only.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { AUTHORITY_STATES } from '../filings/domain/filing';

export const filingResponded = defineEventType('obligations.filing.responded.v1', z.object({
  requirementId: Id.schema,
  obligationId: Id.schema,
  legalEntityId: Id.schema,
  eventType: z.string(),
  authority: z.enum(AUTHORITY_STATES),
}));
