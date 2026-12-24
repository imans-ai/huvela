import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

export const roles = ['manager', 'hr', 'mentor'] as const;
export const states = ['planned', 'held', 'cancelled'] as const;
const text = z.string().trim().min(1).max(4000);
const topics = z.array(z.enum(['aspirations', 'strengths', 'interests', 'possibilities'])).max(4);
const nextStep = z.object({ kind: z.enum(['learning_request', 'learning_assignment', 'development_action', 'profile_update', 'mentoring_signup', 'text']),
  ownerId: Id.schema, dueOn: LocalDate.schema, ref: Id.schema.optional(), text: text.optional(),
}).refine(step => step.kind === 'text' ? !!step.text : !!step.ref);

export const planConversationInput = z.object({ relationshipId: Id.schema, counterpartId: Id.schema, role: z.enum(roles), date: LocalDate.schema, topics: topics.default([]) });
export const recordConversationInput = z.object({ conversationId: Id.schema, summary: text.optional(), privateNote: text.nullable().optional(),
  nextSteps: z.array(nextStep).max(25).optional(), shareWithHR: z.boolean().optional(), shareWithManager: z.boolean().optional(), cancel: z.literal(true).optional(),
}).refine(input => Object.keys(input).length > 1);
export const acknowledgeSummaryInput = z.object({ conversationId: Id.schema, comment: text.optional() });
export type Topics = z.output<typeof topics>;
export type NextStep = z.output<typeof nextStep>;
