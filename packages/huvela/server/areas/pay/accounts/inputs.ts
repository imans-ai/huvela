/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them). Shape only: the
 * scheme's details and who may decide are checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

export const requestInput = z.object({
  relationshipId: Id.schema,
  scheme: z.string().trim().min(1).max(40),
  details: z.record(z.string(), z.string().max(80)),
  holderConfirmed: z.boolean(),
  effectiveFrom: LocalDate.schema.nullish(),
  note: z.string().trim().max(1000).nullish(),
});

export const decideInput = z.object({
  requestId: Id.schema,
  outcome: z.enum(['approved', 'rejected']),
  verificationNote: z.string().trim().max(1000).nullish(),
  comment: z.string().trim().max(1000).nullish(),
});

export const requestRef = z.object({ requestId: Id.schema });

export const listQuery = z.object({ state: z.enum(['pending', 'decided']).optional() });

export const noInput = z.object({}).strict();
