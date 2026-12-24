/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them). Shape only: the
 * pack's part is checked by the commands against the pack's description.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

const part = z.record(z.string(), z.union([z.string().max(200), z.boolean(), z.number()]));

export const profileInput = z.object({
  relationshipId: Id.schema,
  from: LocalDate.schema,
  packData: part,
  reason: z.string().trim().max(1000).nullish(),
});

export const declarationInput = z.object({
  relationshipId: Id.schema,
  kind: z.string().trim().min(1).max(60),
  periodStart: LocalDate.schema,
  packData: part,
  declaredOn: LocalDate.schema,
  evidenceDocumentId: Id.schema.nullish(),
});

export const recordsQuery = z.object({ legalEntityId: Id.schema, date: LocalDate.schema.optional() });
