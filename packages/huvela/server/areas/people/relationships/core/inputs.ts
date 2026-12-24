/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: kinds, categories, contract types, dates and numbers are checked by the group.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { RELATIONSHIP_KINDS } from './domain/traits';
import { CONTRACT_TYPES } from './ports';

const decimal = z.union([z.string().trim().max(12), z.number()]).nullish();

export const contractTermsInput = z.object({
  category: z.string().trim().max(40).nullish(),
  contractType: z.enum(CONTRACT_TYPES).nullish(),
  contractSubtype: z.string().trim().max(40).nullish(),
  plannedEnd: LocalDate.schema.nullish(),
  weeklyHours: decimal,
  fullTimeEquivalent: decimal,
  externalPartyId: Id.schema.nullish(),
  supervisorPartyId: Id.schema.nullish(),
  coordinatorRelationshipId: Id.schema.nullish(),
  serviceDescription: z.string().max(2000).nullish(),
});

export const draftInput = z.object({
  personId: Id.schema,
  legalEntityId: Id.schema,
  kind: z.enum(RELATIONSHIP_KINDS),
  start: LocalDate.schema,
  contractTerms: contractTermsInput.optional(),
  facts: z.record(z.string().max(40), z.unknown()).optional(),
  reasonCode: z.string().trim().max(64).nullish(),
  workEmail: z.string().trim().max(254).nullish(),
  workPhone: z.string().trim().max(40).nullish(),
});

export const relationshipRef = z.object({ relationshipId: Id.schema });

export const confirmInput = z.object({
  relationshipId: Id.schema,
  registrationNumber: z.string().max(40).nullish(),
});

export const cancelInput = z.object({
  relationshipId: Id.schema,
  reason: z.string().max(500),
});

export const correctNumberInput = z.object({
  relationshipId: Id.schema,
  registrationNumber: z.string().max(40),
  reason: z.string().max(500),
});

export const workContactInput = z.object({
  relationshipId: Id.schema,
  workEmail: z.string().trim().max(254).nullish(),
  workPhone: z.string().trim().max(40).nullish(),
});

export const employmentQuery = z.object({
  personId: Id.schema,
  on: LocalDate.schema.optional(),
});

export const draftOptionsQuery = z.object({
  legalEntityId: Id.schema.optional(),
  on: LocalDate.schema.optional(),
});

export const handoverQuery = z.object({});

export const hiringHandoverInput = z.object({
  personId: Id.schema,
});
