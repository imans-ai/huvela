/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: dates, reasons, kinds and the chain rules are checked by the group.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { RELATIONSHIP_KINDS } from '../core/domain/traits';
import { contractTermsInput } from '../core/inputs';
import { SUCCESSION_KINDS } from '../core/schema';

const facts = z.record(z.string().max(40), z.unknown()).optional();

export const terminationInput = z.object({
  relationshipId: Id.schema,
  lastDay: LocalDate.schema,
  reasonCode: z.string().trim().max(64),
});

export const reinstatementInput = z.object({
  relationshipId: Id.schema,
  reasonCode: z.string().trim().max(64).nullish(),
});

export const successorInput = z.object({
  predecessorRelationshipId: Id.schema.nullish(),
  externalPredecessor: z.string().trim().max(500).nullish(),
  personId: Id.schema.nullish(),
  successionKind: z.enum(SUCCESSION_KINDS),
  legalEntityId: Id.schema,
  kind: z.enum(RELATIONSHIP_KINDS),
  start: LocalDate.schema,
  contractTerms: contractTermsInput.optional(),
  facts,
  recognisedServiceFrom: LocalDate.schema.nullish(),
  workEmail: z.string().trim().max(254).nullish(),
  workPhone: z.string().trim().max(40).nullish(),
});

export const correctChainInput = z.object({
  relationshipId: Id.schema,
  predecessorRelationshipId: Id.schema.nullish(),
  externalPredecessor: z.string().trim().max(500).nullish(),
  successionKind: z.enum(SUCCESSION_KINDS).nullish(),
  recognisedServiceFrom: LocalDate.schema.nullish(),
  reason: z.string().max(500),
});

export const transferInput = z.object({
  relationshipId: Id.schema,
  destinationLegalEntityId: Id.schema,
  start: LocalDate.schema,
  kind: z.enum(RELATIONSHIP_KINDS).nullish(),
  reasonCode: z.string().trim().max(64).nullish(),
  contractTerms: contractTermsInput.optional(),
  facts,
  recognisedServiceFrom: LocalDate.schema.nullish(),
  workEmail: z.string().trim().max(254).nullish(),
  workPhone: z.string().trim().max(40).nullish(),
});

export const transferPreviewQuery = z.object({
  relationshipId: Id.schema,
  destinationLegalEntityId: Id.schema,
  start: LocalDate.schema,
});

export const chainQuery = z.object({
  personId: Id.schema,
});

export const formerWorkersInput = z.object({
  personIds: z.array(Id.schema).max(50),
});

export const endingOptionsQuery = z.object({
  legalEntityId: Id.schema,
  on: LocalDate.schema.optional(),
});

export const leavingQuery = z.object({});
