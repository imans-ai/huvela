/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: relations, purposes, scopes, identifiers and dates are checked by the group.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { DESIGNATION_SCOPES } from './schema';

const dependantValues = z.object({
  name: z.string().max(300),
  birthDate: LocalDate.schema.nullish(),
  relation: z.string().trim().min(1).max(64),
  identifier: z.object({
    scheme: z.string().trim().min(1).max(40),
    issuingCountry: z.string().trim().length(2),
    value: z.string().max(64),
  }).nullish(),
  linkedPersonId: Id.schema.nullish(),
});

export const personQuery = z.object({ personId: Id.schema, on: LocalDate.schema.optional() });

export const noInput = z.object({});

export const disposalQuery = z.object({ on: LocalDate.schema.optional() });

export const saveDependantInput = dependantValues.extend({ personId: Id.schema, id: Id.schema.nullish() });

export const proposeDependantInput = dependantValues.extend({ id: Id.schema.nullish() });

export const dependantRef = z.object({ id: Id.schema });

export const disposeDependantInput = z.object({ id: Id.schema, reason: z.string().max(500) });

const designationValues = z.object({
  dependantId: Id.schema,
  purpose: z.string().trim().min(1).max(80),
  scope: z.enum(DESIGNATION_SCOPES),
  legalEntityId: Id.schema.nullish(),
  relationshipId: Id.schema.nullish(),
  validFrom: LocalDate.schema,
  validTo: LocalDate.schema.nullish(),
  data: z.record(z.string().max(60), z.string().max(500)).optional(),
  evidence: z.array(Id.schema).max(20).optional(),
});

export const designateInput = designationValues.extend({ id: Id.schema.nullish() });

export const designationRef = z.object({ id: Id.schema });

export const endDesignationInput = z.object({ id: Id.schema, on: LocalDate.schema, reason: z.string().max(500).nullish() });

export const cancelDesignationInput = z.object({ id: Id.schema, reason: z.string().max(500) });

export const addEvidenceInput = z.object({ id: Id.schema, documentId: Id.schema });
