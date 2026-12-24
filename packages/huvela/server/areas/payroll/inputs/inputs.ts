/** The shapes the `inputs` group's routes accept. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';

const decimal = z.string().trim().regex(/^-?\d{1,12}(?:\.\d{1,6})?$/);

export const entryInput = z.object({
  runId: Id.schema,
  relationshipId: Id.schema,
  elementId: Id.schema,
  quantity: decimal.nullish(),
  amount: decimal.nullish(),
  calculation: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('fixed_amount'), amount: decimal }),
    z.object({ kind: z.literal('rate_of_base'), rate: decimal }),
    z.object({ kind: z.literal('quantity_times_unit'), quantity: decimal, unitValue: decimal }),
  ]).nullish(),
  note: z.string().max(500).nullish(),
});

export const entryRemoval = z.object({ runId: Id.schema, entryId: Id.schema, reason: z.string().trim().min(1).max(500) });

export const mappingQuery = z.object({ legalEntityId: Id.schema });

export const mappingInput = z.object({
  legalEntityId: Id.schema,
  factType: z.string().min(3).max(80),
  qualifier: z.string().max(80).nullish(),
  elementId: Id.schema.nullable(),
});
