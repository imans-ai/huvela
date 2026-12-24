/**
 * The shapes the `formalities` group's routes accept, as zod schemas.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';

const file = z.object({
  name: z.string().trim().min(1).max(300),
  content: z.string().min(1).max(7_200_000),
});

export const absenceRef = z.object({ absenceId: Id.schema });

export const worklistQuery = z.object({
  legalEntityId: Id.schema.nullish(),
  timing: z.enum(['overdue', 'due_soon', 'open']).nullish(),
});

export const completeInput = z.object({
  formalityId: Id.schema,
  evidenceReference: z.string().max(200).nullish(),
  evidence: file.nullish(),
  note: z.string().max(1000).nullish(),
});

export const waiveInput = z.object({ formalityId: Id.schema, reason: z.string().trim().min(1).max(1000) });
