/**
 * The shapes the `feedback` routes accept, as zod schemas. Shape only: every rule is checked by the
 * commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { FEEDBACK_FRAMEWORKS, FEEDBACK_VISIBILITIES, MODERATION_OUTCOMES, REPORT_REASONS } from './domain/visibility';

const text = (max: number) => z.string().max(max);
const body = z.record(z.string().max(40), text(4000).nullish());

export const nothing = z.object({});

export const feedbackRef = z.object({ feedbackId: Id.schema });

export const invitationRef = z.object({ invitationId: Id.schema });

export const personRef = z.object({ personId: Id.schema });

export const periodInput = z.object({ from: LocalDate.schema.nullish(), to: LocalDate.schema.nullish() });

export const feedbackForInput = z.object({ personId: Id.schema, from: LocalDate.schema.nullish(), to: LocalDate.schema.nullish() });

export const sendInput = z.object({
  recipientPersonId: Id.schema.nullish(),
  recipientRelationshipId: Id.schema.nullish(),
  framework: z.enum(FEEDBACK_FRAMEWORKS),
  body,
  visibility: z.enum(FEEDBACK_VISIBILITIES).nullish(),
  competencyVersionId: Id.schema.nullish(),
  goalId: Id.schema.nullish(),
  invitationId: Id.schema.nullish(),
});

export const editInput = z.object({
  feedbackId: Id.schema,
  framework: z.enum(FEEDBACK_FRAMEWORKS).nullish(),
  body: body.nullish(),
  visibility: z.enum(FEEDBACK_VISIBILITIES).nullish(),
  recipientRelationshipId: Id.schema.nullish(),
  competencyVersionId: Id.schema.nullish(),
});

export const archiveInput = z.object({ feedbackId: Id.schema, archived: z.boolean().nullish() });

export const reportInput = z.object({ feedbackId: Id.schema, reason: z.enum(REPORT_REASONS), note: text(1000).nullish() });

export const requestInput = z.object({
  subjectPersonId: Id.schema.nullish(),
  subjectRelationshipId: Id.schema.nullish(),
  inviteePersonIds: z.array(Id.schema).max(20),
  prompt: text(2000).nullish(),
  dueOn: LocalDate.schema.nullish(),
});

export const declineInput = z.object({ invitationId: Id.schema, reason: text(1000).nullish() });

export const moderateInput = z.object({ itemId: Id.schema, outcome: z.enum(MODERATION_OUTCOMES), reason: text(1000).nullish() });

export const countsInput = z.object({ from: LocalDate.schema, to: LocalDate.schema });
