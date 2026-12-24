/**
 * The shapes the rules routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: the parameter, the value's type and every legal limit are checked by the module.
 */
import { z } from 'zod';
import { APPLICABILITY_OUTCOMES, PARTY_ROLES } from './domain/agreements';
import { MONEY_UNITS } from './domain/values';
import { Id } from '../ids';
import { Instant, LocalDate } from '../time';

const parameterKey = z.string().trim().min(1).max(100);
const optionalText = z.string().trim().max(500).nullish();

/** A scalar value in its wire form: a decimal string for a rate, a date or a month-day, a number, a boolean, or money. */
const scalarValue = z.union([
  z.string().trim().min(1).max(40),
  z.number(),
  z.boolean(),
  z.object({ amount: z.string().trim().min(1).max(40), currency: z.string().trim().length(3), unit: z.enum(MONEY_UNITS) }),
]);

/** Qualifier values by name: a code, an id or a whole number. */
const qualifierValues = z.record(z.string().max(60), z.union([z.string().trim().min(1).max(100), z.number().int()]));

/** A value in its wire form, or for a qualified parameter its rows; `null` withdraws. */
const ruleValue = z.union([
  scalarValue,
  z.object({ rows: z.array(z.object({ qualifiers: qualifierValues, value: scalarValue })).min(1).max(500) }),
]).nullable();

export const policyInput = z.object({
  legalEntityId: Id.schema,
  parameterKey,
  from: LocalDate.schema,
  value: ruleValue,
  note: optionalText,
  correction: z.boolean().optional(),
  reason: optionalText,
});

export const policiesQuery = z.object({
  legalEntityId: Id.schema.optional(),
  on: LocalDate.schema.optional(),
});

export const policyQuery = z.object({
  id: Id.schema,
  on: LocalDate.schema.optional(),
});

export const resolutionQuery = z.object({
  parameter: parameterKey,
  relationshipId: Id.schema,
  date: LocalDate.schema,
  asKnownAt: Instant.schema.optional(),
});

// ---------------------------------------------------------------------------------------------
// Collective Agreements

const requiredText = (max: number) => z.string().trim().min(1).max(max);
const longText = z.string().trim().min(1).max(20000);
const nullableDate = LocalDate.schema.nullish();

const scopeLine = z.object({
  legalEntityId: Id.schema,
  establishmentId: Id.schema.nullish(),
  category: z.string().trim().max(200).nullish(),
});

export const agreementInput = z.object({
  instrument: z.string().trim().max(40),
  title: requiredText(300),
  registration: z.string().trim().max(100).nullish(),
  parties: z.array(z.object({
    role: z.enum(PARTY_ROLES),
    name: requiredText(300),
    taxId: z.string().trim().max(40).nullish(),
  })).min(1).max(20),
  validFrom: LocalDate.schema,
  validTo: nullableDate,
  signedOn: nullableDate,
  sourceDocumentId: Id.schema.nullish(),
  principalId: Id.schema.nullish(),
  predecessorId: Id.schema.nullish(),
  scope: z.array(scopeLine).max(100).optional(),
});

export const scopeInput = scopeLine.extend({ agreementId: Id.schema });

const clauseVersion = {
  text: longText,
  value: ruleValue.optional(),
  effectFrom: nullableDate,
  effectTo: nullableDate,
  note: optionalText,
};

export const clauseInput = z.object({
  agreementId: Id.schema,
  number: requiredText(40),
  title: requiredText(300),
  parameterKey: parameterKey.nullish(),
  ...clauseVersion,
});

export const clauseVersionInput = z.object({ clauseId: Id.schema, ...clauseVersion });

export const approveInput = z.object({ versionId: Id.schema });

export const agreementsQuery = z.object({
  on: LocalDate.schema.optional(),
  legalEntityId: Id.schema.optional(),
});

export const agreementQuery = z.object({
  id: Id.schema,
  on: LocalDate.schema.optional(),
});

export const proposeInput = z.object({
  agreementId: Id.schema,
  establishmentIds: z.array(Id.schema).max(500).optional(),
  relationshipIds: z.array(Id.schema).max(500).optional(),
  from: nullableDate,
});

export const confirmInput = z.object({
  decisions: z.array(z.object({
    decisionId: Id.schema,
    outcome: z.enum(APPLICABILITY_OUTCOMES),
    evidence: z.string().trim().max(2000).nullish(),
  })).min(1).max(500),
});

export const applicabilityQuery = z.object({
  legalEntityId: Id.schema.optional(),
  agreementId: Id.schema.optional(),
  on: LocalDate.schema.optional(),
});

export const individualInput = z.object({
  relationshipId: Id.schema,
  parameterKey,
  from: LocalDate.schema,
  acceptanceId: Id.schema,
  note: optionalText,
});

export const emptyQuery = z.object({});
