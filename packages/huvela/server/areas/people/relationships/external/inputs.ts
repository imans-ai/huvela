/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: names, identifiers, roles, answers and dates are checked by the group.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { ANSWERS, REVIEW_OUTCOMES } from './domain/classification';
import { EXTERNAL_PARTY_ROLES, EXTERNAL_PARTY_TYPES } from './domain/parties';

const party = {
  type: z.enum(EXTERNAL_PARTY_TYPES),
  name: z.string().max(200),
  country: z.string().trim().length(2),
  taxIdKind: z.string().trim().max(40).nullish(),
  taxId: z.string().trim().max(40).nullish(),
  roles: z.array(z.enum(EXTERNAL_PARTY_ROLES)).max(EXTERNAL_PARTY_ROLES.length),
  contactEmail: z.string().trim().max(254).nullish(),
  contactPhone: z.string().trim().max(40).nullish(),
};

export const createPartyInput = z.object(party);

export const changePartyInput = z.object({ partyId: Id.schema, ...party });

export const archivePartyInput = z.object({ partyId: Id.schema, archived: z.boolean() });

export const partyRef = z.object({ partyId: Id.schema });

export const listPartiesQuery = z.object({
  text: z.string().trim().max(100).optional(),
  role: z.enum(EXTERNAL_PARTY_ROLES).optional(),
  includeArchived: z.enum(['true', 'false']).optional().transform(value => value === 'true'),
});

export const relationshipRef = z.object({ relationshipId: Id.schema });

export const coordinatorChoicesQuery = z.object({
  legalEntityId: Id.schema,
  text: z.string().trim().max(100).optional(),
  on: LocalDate.schema.optional(),
});

export const engagementQuery = z.object({
  relationshipId: Id.schema,
  on: LocalDate.schema.optional(),
});

const answers = z.record(z.string().max(60), z.object({
  answer: z.enum(ANSWERS),
  note: z.string().max(2000).nullish(),
}));

export const openReviewInput = z.object({
  relationshipId: Id.schema,
  answers: answers.optional(),
});

export const recordReviewInput = z.object({
  reviewId: Id.schema,
  answers,
  conclude: z.boolean().optional(),
  conclusion: z.string().max(4000).nullish(),
  outcome: z.enum(REVIEW_OUTCOMES).nullish(),
  nextReviewOn: LocalDate.schema.nullish(),
});
