/**
 * The shapes the results routes accept, as zod schemas. Shape only: every rule is the operations'.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { SHARING_STAGES } from './domain/compare';

export const roundResults = z.object({ roundId: Id.schema, view: z.string().max(60).nullish() });

export const roundId = z.object({ roundId: Id.schema });

export const seriesId = z.object({ seriesId: Id.schema });

export const advanceSharing = z.object({ roundId: Id.schema, stage: z.enum(SHARING_STAGES) });

export const empty = z.object({});
