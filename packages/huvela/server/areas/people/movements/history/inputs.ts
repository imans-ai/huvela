/** The shapes the history routes accept, as zod schemas. */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';

export const personHistoryQuery = z.object({
  personId: Id.schema,
  includeAll: z.preprocess(value => value === true || value === 'true', z.boolean()).optional(),
});

export const reportHistoryQuery = z.object({ relationshipId: Id.schema });

export const noInput = z.object({}).strict();
