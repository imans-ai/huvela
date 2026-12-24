/**
 * The shapes the approvals routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: the commands check every rule, the route checks with `checkRoute`.
 */
import { z } from 'zod';
import { DATA_CLASSES } from '../../db/schema/columns';
import { listOf, listOfText, listParams, periodParams } from '../http';
import { Id } from '../ids';
import { LocalDate } from '../time';
import { OUTCOMES } from './domain/cases';
import { CONDITION_OPERATORS } from './domain/routes';
import { CASE_SEGMENTS, CASE_STATES } from './schema';
import { SUBSTITUTE_STATES } from './substitutes';

const factValue = z.union([z.string().max(200), z.number(), z.boolean(), z.null()]);

const rule = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('line_manager'), level: z.number().int().min(1).max(5) }),
  z.object({ kind: z.literal('line_manager_of_fact'), fact: z.string().min(1).max(100), level: z.number().int().min(1).max(5) }),
  z.object({ kind: z.literal('unit_head'), unitFact: z.string().min(1).max(100).nullish(), onFact: z.string().min(1).max(100).nullish() }),
  z.object({
    kind: z.literal('profile_holders'),
    profile: z.string().trim().min(1).max(100),
    scopeFact: z.string().max(100).nullish(),
    dataClass: z.enum(DATA_CLASSES).nullish(),
  }),
  z.object({ kind: z.literal('person'), personId: Id.schema }),
]);

const quorum = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('all') }),
  z.object({ kind: z.literal('any') }),
  z.object({ kind: z.literal('n'), count: z.number().int().min(1).max(10) }),
]);

const condition = z.object({
  fact: z.string().min(1).max(100),
  operator: z.enum(CONDITION_OPERATORS),
  value: z.union([factValue, z.array(factValue).max(50)]).optional(),
});

const due = z.object({ amount: z.number().int().min(1).max(365), unit: z.enum(['business_days', 'calendar_days']) });

const stage = z.object({
  key: z.string().min(1).max(60),
  label: z.string().trim().max(120).nullish(),
  approvers: z.array(rule).min(1).max(10),
  quorum,
  conditions: z.array(condition).max(10).optional(),
  due: due.nullish(),
  reminders: z.array(z.number().int().min(1).max(365)).max(5).optional(),
  escalation: rule.nullish(),
  requiredBy: z.string().max(20).nullish(),
});

export const routeDefinition = z.object({
  stages: z.array(stage).min(1).max(10),
  fallback: rule,
  expiry: due.nullish(),
});

export const publishInput = z.object({
  requestType: z.string().min(1).max(100),
  variant: z.string().max(64).nullish(),
  name: z.string().trim().min(1).max(120),
  priority: z.number().int().min(0).max(10_000).optional(),
  conditions: z.array(condition).max(10).optional(),
  definition: routeDefinition,
  retired: z.boolean().optional(),
  note: z.string().trim().max(500).nullish(),
});

export const empty = z.object({});

export const caseQuery = z.object({ caseId: Id.schema });

export const casesQuery = z.object({
  ...listParams,
  ...periodParams,
  state: listOf([...CASE_STATES, ...CASE_SEGMENTS]),
  requestType: listOfText,
});

export const substitutesQuery = z.object({
  ...listParams,
  ...periodParams,
  state: listOf(SUBSTITUTE_STATES),
  requestType: listOfText,
});

export const decideInput = z.object({
  caseId: Id.schema,
  outcome: z.enum(OUTCOMES),
  comment: z.string().trim().max(2000).nullish(),
  statement: z.string().trim().max(2000).nullish(),
});

export const withdrawInput = z.object({ caseId: Id.schema, reason: z.string().trim().max(500).nullish() });

export const reassignInput = z.object({
  caseId: Id.schema,
  stepId: Id.schema.nullish(),
  personId: Id.schema,
  reason: z.string().trim().min(1).max(500),
});

export const substituteInput = z.object({
  approverPersonId: Id.schema.nullish(),
  substitutePersonId: Id.schema,
  from: LocalDate.schema,
  to: LocalDate.schema,
  requestTypes: z.array(z.string().min(1).max(100)).max(50).nullish(),
  reason: z.string().trim().max(500).nullish(),
});

export const substituteEnd = z.object({ id: Id.schema });

export const awayInput = z.object({
  substitutePersonId: Id.schema,
  from: LocalDate.schema,
  to: LocalDate.schema,
  reason: z.string().trim().max(500).nullish(),
});

export const searchInput = z.object({ text: z.string().max(100) });
