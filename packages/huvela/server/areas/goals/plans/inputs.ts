/**
 * The shapes the goal routes accept, as zod schemas. Shape only: the definition's rules, the owner,
 * the cycle's scope and who may act are checked by the module, which reports each refused field.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import {
  AMBITIONS, BINDING_MODES, BOUNDS, DIRECTIONS, KEY_RESULT_KINDS, KEY_RESULT_SOURCES, OBSERVATION_CADENCES, PRESETS, VISIBILITIES,
} from './domain/model';

const text = (max: number) => z.string().max(max);
const decimal = z.string().max(40).nullable().optional();

export const owner = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('organization') }),
  z.object({ kind: z.literal('org_unit'), unitId: Id.schema }),
  z.object({ kind: z.literal('relationship'), relationshipId: Id.schema }),
]);

const keyResult = z.object({
  id: z.string().max(64).nullable().optional(),
  title: text(200),
  kind: z.enum(KEY_RESULT_KINDS),
  direction: z.enum(DIRECTIONS).nullable().optional(),
  unitLabel: text(40).nullable().optional(),
  currency: text(3).nullable().optional(),
  startValue: decimal,
  targetValue: decimal,
  bound: z.enum(BOUNDS).nullable().optional(),
  lowerValue: decimal,
  upperValue: decimal,
  observationCadence: z.enum(OBSERVATION_CADENCES).nullable().optional(),
  milestones: z.array(z.object({
    id: z.string().max(64).nullable().optional(),
    title: text(200),
    dueOn: z.string().max(10).nullable().optional(),
    weight: decimal,
  })).max(20).nullable().optional(),
  weight: decimal,
  source: z.enum(KEY_RESULT_SOURCES).nullable().optional(),
  indicatorId: Id.schema.nullish(),
  bindingMode: z.enum(BINDING_MODES).nullish(),
  sourceGoalId: Id.schema.nullish(),
  pace: z.boolean().nullable().optional(),
});

export const definition = z.object({
  title: text(200),
  description: text(4000).nullable().optional(),
  ambition: z.enum(AMBITIONS).nullable().optional(),
  startsOn: LocalDate.schema.nullable().optional(),
  dueOn: LocalDate.schema.nullable().optional(),
  weight: decimal,
  keyResults: z.array(keyResult).max(10).nullable().optional(),
});

export const templateInput = definition.pick({ title: true, description: true, ambition: true }).extend({
  id: Id.schema.optional(),
  keyResults: z.array(keyResult.pick({ title: true, kind: true, direction: true, unitLabel: true, currency: true, bound: true, observationCadence: true }).extend({
    milestones: z.array(z.object({ title: text(200) })).max(20).optional(),
  })).max(10).optional(),
});

export const draftGoalInput = z.object({
  cycleId: Id.schema,
  owner,
  definition,
  visibility: z.enum(VISIBILITIES).nullable().optional(),
  accountableRelationshipId: Id.schema.nullable().optional(),
  preset: z.enum(PRESETS).nullable().optional(),
});

export const editGoalInput = z.object({
  goalId: Id.schema,
  definition,
  reason: text(1000).optional(),
  kind: z.enum(['change', 'correction']).optional(),
  effectiveOn: LocalDate.schema.optional(),
});

export const planIdInput = z.object({ planId: Id.schema });
export const acknowledgeGoalInput = z.object({ goalId: Id.schema, disagreement: text(1000).optional() });

export const goalIdInput = z.object({ goalId: Id.schema });

export const cancelGoalInput = z.object({ goalId: Id.schema, reason: text(1000) });

export const reassignGoalInput = z.object({
  goalId: Id.schema,
  owner: owner.nullable().optional(),
  accountableRelationshipId: Id.schema.nullable().optional(),
  reason: text(1000),
});

export const manageAudienceInput = z.object({
  goalId: Id.schema,
  visibility: z.enum(VISIBILITIES).nullable().optional(),
  contributors: z.array(z.union([z.object({ relationshipId: Id.schema }), z.object({ unitId: Id.schema })])).max(50).nullable().optional(),
  reporters: z.array(z.object({ keyResultId: Id.schema, relationshipId: Id.schema.nullable() })).max(10).nullable().optional(),
  namedViewers: z.array(Id.schema).max(50).nullable().optional(),
});

export const myGoalsQuery = z.object({ cycleId: Id.schema.optional() });

export const collectiveGoalsQuery = z.object({ cycleId: Id.schema, unitId: Id.schema.optional() });

export const personGoalsQuery = z.object({ personId: Id.schema });
