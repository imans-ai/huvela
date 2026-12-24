/** The shapes the `statements` group's routes accept. Shape only: the rules are the commands'. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { QUESTION_STATES } from './schema';

export const publishInput = z.object({
  runId: Id.schema,
  statementIds: z.array(Id.schema).max(2000).nullish(),
  supersedeReason: z.string().max(500).nullish(),
});

export const withholdInput = z.object({ statementId: Id.schema, reason: z.string().trim().min(1).max(500) });

export const paymentInput = z.object({
  runId: Id.schema,
  paidOn: LocalDate.schema,
  relationshipId: Id.schema.nullish(),
  confirmsAll: z.boolean(),
  note: z.string().max(1000).nullish(),
  file: z.object({ name: z.string().trim().min(1).max(200), content: z.string().min(8) }).nullish(),
  onBehalfOf: z.string().max(160).nullish(),
});

export const evidenceWaiver = z.object({ runId: Id.schema, fact: z.enum(['publication', 'payment']), reason: z.string().trim().min(1).max(1000) });

export const statementRef = z.object({ id: Id.schema });

export const questionInput = z.object({ statementId: Id.schema, text: z.string().trim().min(1).max(2000) });

export const answerInput = z.object({ questionId: Id.schema, answer: z.string().trim().min(1).max(4000) });

export const questionRef = z.object({ questionId: Id.schema });

export const questionList = z.object({ state: z.enum(QUESTION_STATES).optional() });

export const noInput = z.object({});
