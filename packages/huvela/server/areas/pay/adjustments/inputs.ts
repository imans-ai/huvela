/**
 * The shapes the group's routes accept, as zod schemas. Shape only: the rules are the commands'.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { ADJUSTMENT_STATES, LAPSED_DECISIONS } from './domain/adjustment';

export const adjustmentList = z.object({
  legalEntityId: Id.schema.optional(),
  state: z.enum(ADJUSTMENT_STATES).optional(),
});

export const adjustmentRef = z.object({ adjustmentId: Id.schema });

export const planInput = z.object({
  agreementId: Id.schema,
  clauseVersionId: Id.schema,
  legalEntityId: Id.schema,
});

export const reviseInput = z.object({
  adjustmentId: Id.schema,
  relationshipId: Id.schema,
  state: z.enum(['resolved', 'excluded']),
  proposedAmount: z.string().trim().max(20).nullish(),
  note: z.string().max(500),
});

export const withdrawInput = z.object({
  adjustmentId: Id.schema,
  reason: z.string().max(500),
});

export const noInput = z.object({}).strict();

export const lapsedList = z.object({ legalEntityId: Id.schema.optional() });

export const lapsedDecision = z.object({
  clauseId: Id.schema,
  legalEntityId: Id.schema,
  decision: z.enum(LAPSED_DECISIONS),
  from: LocalDate.schema.nullish(),
  reviewOn: LocalDate.schema.nullish(),
  note: z.string().max(500).nullish(),
});
