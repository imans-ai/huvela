import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { DECISIONS, REASONS } from './schema';

export const round = z.object({ roundId: Id.schema });
export const ref = round.extend({ ref: Id.schema });
export const review = ref.extend({ status: z.enum(DECISIONS), rendition: z.string().max(3000).nullish(), reason: z.enum(REASONS).nullish(), risk: z.boolean().optional() });
export const tag = ref.extend({ themes: z.array(z.string().max(60)).max(30), tags: z.array(z.string().max(60)).max(10), risk: z.boolean().optional() });
export const reviewers = round.extend({ personIds: z.array(Id.schema).min(1).max(3) });
export const separation = z.object({ strict: z.boolean() });
export const empty = z.object({});
