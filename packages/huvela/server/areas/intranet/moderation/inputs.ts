/**
 * The shapes the moderation routes accept, as zod schemas (the screens mirror them). Shape only:
 * who may decide, the parties and every rule are checked by the module.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { MODERATION_TARGET_KINDS, OUTCOMES, QUEUE_VIEWS, REPORT_REASONS, RESTRICTION_REASONS } from './domain/model';

export const reportInput = z.object({
  target: z.object({ kind: z.enum(MODERATION_TARGET_KINDS), id: Id.schema }),
  reason: z.enum(REPORT_REASONS),
  note: z.string().max(2000).nullable().optional(),
  shareWithEthics: z.boolean().optional(),
});

export const decideInput = z.object({ caseId: Id.schema, outcome: z.enum(OUTCOMES), reason: z.string().max(2000).nullable().optional() });

export const appealInput = z.object({ caseId: Id.schema, text: z.string().max(2000) });

export const caseInput = z.object({ caseId: Id.schema });

export const queueQuery = z.object({ view: z.enum(QUEUE_VIEWS).nullable().optional(), spaceId: Id.schema.nullable().optional() });

/** The route names the case `caseId`, as its commands do. */
export const caseQuery = z.object({ caseId: Id.schema }).transform(input => ({ id: input.caseId }));

export const restrictInput = z.union([
  z.object({ confirm: Id.schema }),
  z.object({
    personId: Id.schema,
    spaceId: Id.schema.nullable().optional(),
    days: z.number().int(),
    reason: z.enum(RESTRICTION_REASONS),
    note: z.string().max(2000).nullable().optional(),
    caseId: Id.schema.nullable().optional(),
  }),
]);

export const endRestrictionInput = z.object({ id: Id.schema, reason: z.string().max(2000).nullable().optional() });

export const wordListQuery = z.object({});

export const wordListInput = z.object({ terms: z.array(z.string().max(200)).max(400) });
