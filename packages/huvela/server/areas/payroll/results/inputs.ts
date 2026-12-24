/** The shapes the `results` group's routes accept. Shape only: the rules are the commands'. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { STATEMENT_KINDS, VARIANCE_RESOLUTIONS } from './schema';

export const receiveInput = z.object({
  runId: Id.schema,
  files: z.array(z.object({
    name: z.string().trim().min(1).max(200),
    content: z.string().min(8),
    kind: z.enum(STATEMENT_KINDS).nullish(),
  })).min(1).max(500),
  note: z.string().max(1000).nullish(),
  onBehalfOf: z.string().max(160).nullish(),
});

export const matchInput = z.object({
  matchId: Id.schema,
  action: z.enum(['confirm', 'assign', 'quarantine', 'dismiss']),
  relationshipId: Id.schema.nullish(),
  kind: z.enum(STATEMENT_KINDS).nullish(),
  reason: z.string().max(500).nullish(),
});

export const varianceInput = z.object({ varianceId: Id.schema, resolution: z.enum(VARIANCE_RESOLUTIONS), reason: z.string().trim().min(1).max(1000) });

export const matchRef = z.object({ matchId: Id.schema });
