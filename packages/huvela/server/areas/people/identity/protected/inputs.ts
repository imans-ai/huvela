/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: fields, codes, Legal Entities and dates are checked by the group.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { DECLARATION_ANSWERS, DECLARATION_SOURCES, QUOTA_BASES, QUOTA_KINDS, QUOTA_STATUSES, SELF_IDENTIFICATION_ANSWERS, SELF_IDENTIFICATION_QUESTIONS } from './schema';

export const personQuery = z.object({ personId: Id.schema, on: LocalDate.schema.optional() });

export const noInput = z.object({});

export const recordStatutoryDeclarationInput = z.object({
  personId: Id.schema,
  legalEntityId: Id.schema,
  field: z.string().trim().min(1).max(60),
  answer: z.enum(DECLARATION_ANSWERS),
  value: z.string().trim().max(60).nullish(),
  source: z.enum(DECLARATION_SOURCES),
  declaredOn: LocalDate.schema,
});

export const recordQuotaEligibilityInput = z.object({
  personId: Id.schema,
  legalEntityId: Id.schema,
  quota: z.enum(QUOTA_KINDS).optional(),
  status: z.enum(QUOTA_STATUSES),
  // The staff form transcribes evidence; only server callers use the Assessment port.
  basis: z.object({
    kind: z.literal('transcribed'),
    qualification: z.enum(QUOTA_BASES).nullable(),
    assessorName: z.string().trim().min(1).max(200),
    council: z.string().trim().min(1).max(80),
    registration: z.string().trim().min(1).max(80),
    file: z.object({ name: z.string().min(1).max(255), content: z.string().min(1) }),
  }).nullish(),
  assessedOn: LocalDate.schema,
  validUntil: LocalDate.schema.nullish(),
});

export const recordSelfIdentificationInput = z.object({
  answers: z.array(z.object({
    question: z.enum(SELF_IDENTIFICATION_QUESTIONS),
    answer: z.enum(SELF_IDENTIFICATION_ANSWERS),
    value: z.string().trim().max(60).nullish(),
  })).min(1).max(SELF_IDENTIFICATION_QUESTIONS.length),
});
