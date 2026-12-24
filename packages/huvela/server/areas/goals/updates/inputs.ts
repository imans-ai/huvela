/**
 * The shapes the update routes accept, as zod schemas. Shape only: who may write what, the dates
 * and each Reading against its line are checked by the module, which reports each refused field.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { DECLARED_STATUSES, LABEL_MAX, LINK_MAX, MAX_LINKS, NOTE_MAX, REASON_MAX } from './domain/update';

const note = z.object({
  progress: z.string().max(NOTE_MAX).nullable().optional(),
  obstacles: z.string().max(NOTE_MAX).nullable().optional(),
  nextSteps: z.string().max(NOTE_MAX).nullable().optional(),
});

const reading = z.object({
  keyResultId: Id.schema,
  value: z.string().max(40).nullable().optional(),
  milestonesDone: z.array(z.string().max(64)).max(20).nullable().optional(),
  done: z.boolean().nullable().optional(),
});

const evidence = z.object({ url: z.string().max(LINK_MAX), label: z.string().max(LABEL_MAX).nullable().optional() });

const content = {
  status: z.enum(DECLARED_STATUSES).nullable().optional(),
  note: note.nullable().optional(),
  readings: z.array(reading).max(10).nullable().optional(),
  evidence: z.array(evidence).max(MAX_LINKS).nullable().optional(),
};

export const postUpdateInput = z.object({ goalId: Id.schema, asOf: LocalDate.schema, ...content });

export const correctUpdateInput = z.object({ updateId: Id.schema, reason: z.string().max(REASON_MAX), asOf: LocalDate.schema.nullable().optional(), ...content });

export const goalIdInput = z.object({ goalId: Id.schema });

export const handoverNoteInput = z.object({ goalId: Id.schema, text: z.string().max(NOTE_MAX) });

export const cycleQuery = z.object({ cycleId: Id.schema.optional() });
