/** The shapes the hand-off routes accept (the gap worklist), as zod schemas. Shape only. */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { GAP_DECISIONS } from './schema';

export const gapsQuery = z.object({
  legalEntityId: Id.schema.nullish(),
  from: LocalDate.schema.nullish(),
  to: LocalDate.schema.nullish(),
});

export const classifyInput = z.object({
  gapKey: z.string().trim().min(1).max(200),
  relationshipId: Id.schema,
  date: LocalDate.schema,
  revision: z.string().trim().min(1).max(200),
  decision: z.enum(GAP_DECISIONS),
  typeCode: z.string().trim().min(1).max(64).nullish(),
  note: z.string().trim().max(2000).nullish(),
});
