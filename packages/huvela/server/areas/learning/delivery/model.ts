import { z } from 'zod';
import { audienceInputs } from '../../../kernel/audience';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

export const assignInput = z.object({
  relationshipId: Id.schema,
  target: z.object({ kind: z.enum(['item', 'path', 'certification']), id: Id.schema }),
  origin: z.enum(['self', 'manager', 'administrator', 'rule', 'requirement', 'path', 'journey', 'development_plan', 'eventual']),
  originRef: Id.schema,
  dueOn: LocalDate.schema.optional(),
  reason: z.string().trim().max(1000).optional(),
});
export const ruleInput = z.object({
  ruleId: Id.schema.optional(), name: z.string().trim().min(1).max(150), audienceVersionId: Id.schema.optional(), audience: audienceInputs.createNamedInput.shape.definition.optional(),
  target: z.object({ kind: z.enum(['item', 'path']), id: Id.schema }),
  effectiveOn: LocalDate.schema, dueDays: z.number().int().min(0).max(3650).optional(), keepInSync: z.boolean(),
}).refine(input => Boolean(input.audienceVersionId) !== Boolean(input.audience));
export const requestInput = z.object({
  relationshipId: Id.schema,
  course: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('item'), itemId: Id.schema }),
    z.object({ kind: z.literal('external'), title: z.string().trim().min(1).max(150), provider: z.string().trim().min(1).max(150),
      link: z.url({ protocol: /^https?$/ }).optional(), from: LocalDate.schema, to: LocalDate.schema, minutes: z.number().int().positive() }),
  ]),
  amount: z.string().regex(/^\d{1,14}(\.\d{1,4})?$/), currency: z.string().regex(/^[A-Z]{3}$/),
  costCentreId: Id.schema.optional(), workingHours: z.boolean(), justification: z.string().trim().min(1).max(1000),
});
export type RequestDetails = Omit<z.output<typeof requestInput>, 'relationshipId'>;
