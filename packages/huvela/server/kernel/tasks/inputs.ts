/**
 * The shapes the tasks routes accept, as zod schemas (the screens mirror them). Shape only: the
 * commands check every rule.
 */
import { z } from 'zod';
import { Id } from '../ids';

export const empty = z.object({});

export const listQuery = z.object({ listId: Id.schema });

export const taskQuery = z.object({ taskId: Id.schema });

const evidence = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('confirmation'), confirmed: z.boolean(), note: z.string().trim().max(1000).nullish() }),
  z.object({ kind: z.literal('document'), documentId: Id.schema.nullish(), requestId: Id.schema.nullish() }),
  z.object({ kind: z.literal('questionnaire'), admissionId: Id.schema }),
  z.object({ kind: z.literal('acceptance'), requestId: Id.schema }),
]);

export const completeInput = z.object({ taskId: Id.schema, evidence: evidence.nullish() });

export const reassignInput = z.object({ taskId: Id.schema, personId: Id.schema, reason: z.string().trim().min(1).max(500) });

export const searchInput = z.object({ text: z.string().max(100) });
