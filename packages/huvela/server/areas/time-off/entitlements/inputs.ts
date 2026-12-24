/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them). Shape only: the
 * commands check every rule (the policy's closed method set, the audience's references).
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { RELATIONSHIP_KINDS } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { ACCRUAL_FREQUENCIES, CYCLE_ANCHORS, POLICY_METHODS } from './domain/policy';
import { Quantity, ROUNDINGS } from './domain/quantity';
import { UNITS } from './domain/units';
import { POLICY_STATES } from './schema';

/** An exact decimal on the wire, read as a quantity. */
const quantity = z.string().trim().regex(/^-?\d{1,9}(?:\.\d{1,4})?$/).transform(value => Quantity.parse(value));
const typeCode = z.string().trim().min(1).max(80);

export const empty = z.object({});

export const policyRules = z.object({
  method: z.enum(POLICY_METHODS),
  unit: z.enum(UNITS),
  quantity: quantity.nullable(),
  ratePerHour: quantity.nullable(),
  frequency: z.enum(ACCRUAL_FREQUENCIES).nullable(),
  rounding: z.object({ step: quantity, mode: z.enum(ROUNDINGS) }),
  cycle: z.object({ anchor: z.enum(CYCLE_ANCHORS), month: z.number().int().min(1).max(12), day: z.number().int().min(1).max(28) }),
  prorate: z.boolean(),
  seniorityTiers: z.array(z.object({ afterYears: z.number().int().min(1).max(60), extra: quantity })).max(20),
  carryOver: z.object({ cap: quantity.nullable(), expiresAfterMonths: z.number().int().min(1).max(60).nullable() }).nullable(),
  negativeLimit: quantity,
  waitingDays: z.number().int().min(0).max(730),
  pausingCategories: z.array(z.string().trim().min(1).max(40)).max(20),
});

export const policyAudience = z.object({
  legalEntityIds: z.array(Id.schema).max(100),
  establishmentIds: z.array(Id.schema).max(500),
  relationshipKinds: z.array(z.enum(RELATIONSHIP_KINDS)).max(RELATIONSHIP_KINDS.length),
  workerCategories: z.array(z.string().trim().min(1).max(40)).max(100),
  unitIds: z.array(Id.schema).max(500),
});

export const savePolicyInput = z.object({
  id: Id.schema.nullish(),
  name: z.string().trim().min(1).max(200),
  absenceTypeCode: typeCode,
  rules: policyRules,
  audience: policyAudience,
  validFrom: LocalDate.schema,
  state: z.enum(POLICY_STATES),
  note: z.string().trim().max(1000).nullish(),
});

export const simulatePolicyInput = z.object({
  absenceTypeCode: typeCode,
  rules: policyRules,
  audience: policyAudience,
  validFrom: LocalDate.schema,
});

export const policyQuery = z.object({ policyId: Id.schema });

export const assignPolicyInput = z.object({
  relationshipId: Id.schema,
  absenceTypeCode: typeCode,
  policyId: Id.schema.nullable(),
  from: LocalDate.schema,
  reason: z.string().trim().min(1).max(500),
});

export const balancesQuery = z.object({
  relationshipId: Id.schema,
  asOf: LocalDate.schema.nullish(),
});

export const ledgerQuery = z.object({
  relationshipId: Id.schema,
  lotId: Id.schema.nullish(),
});

export const reconcileInput = z.object({
  relationshipId: Id.schema,
  asOf: LocalDate.schema.nullish(),
});
