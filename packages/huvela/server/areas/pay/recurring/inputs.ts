/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them). Shape only: the
 * rules (the element's channel, the Calculation Kinds it allows, the authorisation) are checked by
 * the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { COMMAND_ORIGINS } from './domain/recurring';

const terms = z.object({
  kind: z.enum(['fixed_amount', 'rate_of_base', 'quantity_times_unit', 'table_lookup']),
  amount: z.string().trim().max(24).nullish(),
  rate: z.string().trim().max(24).nullish(),
  quantity: z.string().trim().max(24).nullish(),
  unitValue: z.string().trim().max(24).nullish(),
  parameter: z.string().trim().max(120).nullish(),
});

export const listQuery = z.object({
  legalEntityId: Id.schema.optional(),
  elementId: Id.schema.optional(),
  status: z.enum(['active', 'ended', 'all']).optional(),
});

export const startInput = z.object({
  relationshipId: Id.schema,
  elementId: Id.schema,
  origin: z.enum(COMMAND_ORIGINS),
  terms,
  from: LocalDate.schema,
  authorisationId: Id.schema.nullish(),
  decisionRef: z.string().trim().max(200).nullish(),
  reason: z.string().trim().max(1000).nullish(),
});

export const changeInput = z.object({
  recurringId: Id.schema,
  terms,
  from: LocalDate.schema,
  reason: z.string().trim().max(1000).nullish(),
});

export const endInput = z.object({
  recurringId: Id.schema,
  from: LocalDate.schema,
  reason: z.string().trim().min(1).max(1000),
});

export const personRef = z.object({ personId: Id.schema });

export const noInput = z.object({}).strict();
