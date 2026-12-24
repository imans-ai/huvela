import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { OUTCOMES, VISIBILITIES } from './schema';

export const save = z.object({
  source: z.object({ roundId: Id.schema, cellKey: z.string().min(1).max(300), kind: z.enum(['theme', 'item']), key: z.string().min(1).max(100) }).strict(),
  title: z.string().trim().min(1).max(200),
  heard: z.string().trim().min(1).max(2000),
  objective: z.string().trim().min(1).max(2000),
  willDo: z.string().trim().min(1).max(2000),
  dueOn: LocalDate.schema,
  visibility: z.enum(VISIBILITIES),
  ownerPersonId: Id.schema.optional(),
}).strict();

export const planId = z.object({ planId: Id.schema });
export const outcome = planId.extend({ outcome: z.enum(OUTCOMES) });
export const roundId = z.object({ roundId: Id.schema });
export const empty = z.object({});
