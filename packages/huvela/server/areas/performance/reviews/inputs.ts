/**
 * The shapes the `reviews` routes accept, as zod schemas. Shape only: every rule is checked by the
 * commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { AMENDMENT_REASONS, CONTEST_GROUNDS } from './schema';
import { CONTEST_FILE_COUNT, CONTEST_FILE_MAX } from './contest';

const answer = z.union([z.number(), z.string().max(5000), z.array(z.string().max(64)).max(20), z.null()]);
const answers = z.record(z.string().max(120), answer);
const text = (max: number) => z.string().max(max);

export const nothing = z.object({});

export const raterRef = z.object({ raterId: Id.schema });

export const reviewRef = z.object({ reviewId: Id.schema });

export const contestInput = reviewRef.extend({ ground: z.enum(CONTEST_GROUNDS), text: text(5000),
  files: z.array(z.object({ name: text(250), content: text(Math.ceil(CONTEST_FILE_MAX / 3) * 4) })).max(CONTEST_FILE_COUNT).optional() });
const changes = z.object({ summary: text(5000).optional(), finalRating: text(40).optional() });
export const amendmentInput = reviewRef.extend({ reason: z.enum(AMENDMENT_REASONS), changes, note: text(5000).optional() });
export const contestDecisionInput = z.object({ caseId: Id.schema, reasoning: text(5000), changes: changes.optional(), reassess: z.boolean().optional(), uphold: z.boolean().optional(), caseVersion: z.number().int().positive().optional() });
export const resultDocumentInput = reviewRef.extend({ version: z.coerce.number().int().positive().optional() });

export const cycleRef = z.object({ cycleId: Id.schema });

export const personRef = z.object({ personId: Id.schema });

const recognitionIds = z.array(Id.schema).optional();
export const draftInput = z.object({ raterId: Id.schema, answers, recognitionIds, expectedVersion: z.number().int().min(0) });

export const submitInput = z.object({ raterId: Id.schema, answers, recognitionIds });
const nominee = z.object({ personId: Id.schema, relation: z.enum(['peer', 'other']), acceptWarnings: z.boolean().optional() });
export const proposeInput = reviewRef.extend({ nominees: z.array(nominee).min(1).max(50) });
export const confirmInput = reviewRef.extend({ nominees: z.array(nominee).max(50).optional() });
export const nomineeOptionsInput = reviewRef.extend({ text: z.string().max(100) });
export const declineRatingInput = raterRef.extend({ reason: z.enum(['not_enough_exposure', 'conflict_of_interest', 'workload', 'other']) });
export const redactInput = reviewRef.extend({ handle: z.string().uuid(), reason: z.string().trim().min(1).max(1000) });

export const returnInput = z.object({ raterId: Id.schema, reason: text(1000) });

export const conclusionInput = z.object({
  reviewId: Id.schema,
  summary: text(5000),
  decidedRating: z.string().max(40).nullish(),
  justification: text(5000).nullish(),
  potential: z.object({ rating: z.string().max(40), answers: z.record(z.string(), z.number().int()), justification: text(5000) }).optional(),
});

export const releaseInput = z.object({ reviewId: Id.schema, conversationHeldOn: LocalDate.schema.nullish() });

export const acknowledgeInput = z.object({
  reviewId: Id.schema,
  contentHash: z.string().max(128),
  confirmed: z.boolean(),
  reply: text(5000).nullish(),
  locale: z.string().max(12).nullish(),
});

export const declineInput = z.object({ reviewId: Id.schema, reply: text(5000).nullish() });
