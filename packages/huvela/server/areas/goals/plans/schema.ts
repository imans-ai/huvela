/**
 * Tables of operation group `plans` of the `goals` area, in the `huvela` schema (ADR 0013),
 * prefixed `goals_`. Re-exported by the area's `schema.ts`.
 *
 * - `goals_plan`: one owner's Goal Plan for one cycle: unique per cycle and owner.
 * - `goals_goal`: a Goal: its owner (the Organization, a unit, or an Employment Relationship with
 *   its Person and Legal Entity), the Accountable of a collective goal, state, visibility, preset,
 *   who set it, and its current definition. A goal owned by a relationship is Data Class
 *   `performance` (ADR 0114): its definition columns carry the class, read through the access
 *   module; a collective goal's are business records, read by the area's visibility rule.
 * - `goals_key_result`: a Key Result line of a goal, with a stable id: kind, direction, unit or
 *   currency, start value and target (decimal strings), bound and limits, observation cadence,
 *   milestones, weight, source, pace hint, state, and its Reporter.
 * - `goals_contributor`: a Contributor of a goal, a relationship (with its Person) or a unit, over
 *   `[valid_from, valid_to)`; what the Involvement Rule reads.
 * - `goals_named_viewer`: a named viewer of a confidential goal, over `[valid_from, valid_to)`.
 *
 * The definition held here is the goal's current one; the plan lock, the Baseline and Goal
 * Revisions keep its history. Units, relationships, Persons and Legal Entities
 * belong to other modules: their ids carry no foreign key and are checked through those modules'
 * entry points.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { timelineTable } from '../../../kernel/timeline';
import { goalsCycle } from '../cycles/schema';
import type { Definition } from './domain/definition';
import type { TemplateDefinition } from './templates';
import {
  AMBITIONS, BINDING_MODES, BOUNDS, DIRECTIONS, GOAL_STATES, KEY_RESULT_KINDS, KEY_RESULT_SOURCES, KEY_RESULT_STATES, type Milestone, OBSERVATION_CADENCES, OWNER_KINDS,
  PLAN_STATES, PRESETS, SET_BY, VISIBILITIES,
} from './domain/model';

export const goalsPlan = tenantTable('goals_plan', {
  cycleId: idColumn('cycle_id').notNull(),
  ownerKind: enumColumn('owner_kind', OWNER_KINDS).notNull(),
  ownerUnitId: idColumn('owner_unit_id'),
  ownerRelationshipId: idColumn('owner_relationship_id'),
  ownerPersonId: idColumn('owner_person_id'),
  ownerLegalEntityId: idColumn('owner_legal_entity_id'),
  /** `organization`, `org_unit:<id>` or `relationship:<id>`: what the plan is unique by in its cycle. */
  ownerKey: text('owner_key').notNull(),
  state: enumColumn('state', PLAN_STATES).notNull().default('open'),
  version: integer('version').notNull().default(1),
  submittedVersionId: idColumn('submitted_version_id'),
  approvalCaseId: idColumn('approval_case_id'),
}, (table, { reference }) => [
  reference(table.cycleId, goalsCycle),
  unique('goals_plan_owner_unique').on(table.organizationId, table.cycleId, table.ownerKey),
]);

export const goalsTemplate = tenantTable('goals_template', {
  version: integer('version').notNull().default(1),
});

export const goalsTemplateVersion = tenantTable('goals_template_version', {
  templateId: idColumn('template_id').notNull(),
  version: integer('version').notNull(),
  definition: jsonb('definition').$type<TemplateDefinition>().notNull(),
}, (table, { reference }) => [
  reference(table.templateId, goalsTemplate),
  unique('goals_template_version_number_unique').on(table.organizationId, table.templateId, table.version),
]);

export const goalsBatch = tenantTable('goals_batch', {
  cycleId: idColumn('cycle_id').notNull(),
  templateVersionId: idColumn('template_version_id'),
}, (table, { reference }) => [reference(table.cycleId, goalsCycle), reference(table.templateVersionId, goalsTemplateVersion)]);

export const goalsJourneyAction = tenantTable('goals_journey_action', {
  journeyId: idColumn('journey_id').notNull(),
  itemKey: text('item_key').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  referenceDate: localDateColumn('reference_date'),
  templateIds: jsonb('template_ids').$type<readonly string[]>().notNull(),
  batchIds: jsonb('batch_ids').$type<readonly string[]>().notNull().default(sql`'[]'::jsonb`),
  cycleId: idColumn('cycle_id'),
  cancelledAt: instantColumn('cancelled_at'),
}, (table, { reference }) => [reference(table.cycleId, goalsCycle), unique('goals_journey_action_item_unique').on(table.organizationId, table.journeyId, table.itemKey)]);

export const goalsGoal = tenantTable('goals_goal', {
  code: text('code'),
  importRunId: idColumn('import_run_id'),
  batchId: idColumn('batch_id'),
  predecessorGoalId: idColumn('predecessor_goal_id'),
  planId: idColumn('plan_id').notNull(),
  cycleId: idColumn('cycle_id').notNull(),
  ownerKind: enumColumn('owner_kind', OWNER_KINDS).notNull(),
  ownerUnitId: idColumn('owner_unit_id'),
  ownerRelationshipId: idColumn('owner_relationship_id'),
  ownerPersonId: idColumn('owner_person_id'),
  ownerLegalEntityId: idColumn('owner_legal_entity_id'),
  accountableRelationshipId: idColumn('accountable_relationship_id'),
  accountablePersonId: idColumn('accountable_person_id'),
  state: enumColumn('state', GOAL_STATES).notNull().default('draft'),
  visibility: enumColumn('visibility', VISIBILITIES).notNull(),
  preset: enumColumn('preset', PRESETS).notNull().default('simple'),
  setBy: enumColumn('set_by', SET_BY).notNull(),
  setByRelationshipId: idColumn('set_by_relationship_id'),
  title: classified(text('title').notNull(), 'performance'),
  description: classified(text('description'), 'performance'),
  ambition: classified(enumColumn('ambition', AMBITIONS).notNull().default('committed'), 'performance'),
  startsOn: localDateColumn('starts_on').notNull(),
  dueOn: localDateColumn('due_on').notNull(),
  /** A decimal string, used only when the cycle has goal weights. */
  weight: classified(text('weight'), 'performance'),
  activatedOn: localDateColumn('activated_on'),
  addedAfterLock: boolean('added_after_lock').notNull().default(false),
  baselineDefinitionId: idColumn('baseline_definition_id'),
  baselineCapturedOn: localDateColumn('baseline_captured_on'),
  acknowledgedAt: instantColumn('acknowledged_at'),
  disagreementNote: classified(text('disagreement_note'), 'performance'),
  cancelledOn: localDateColumn('cancelled_on'),
  cancelReason: classified(text('cancel_reason'), 'performance'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.planId, goalsPlan),
  reference(table.cycleId, goalsCycle),
  reference(table.batchId, goalsBatch),
  foreignKey({ name: 'goals_goal_predecessor_goal_id_fk', columns: [table.organizationId, table.predecessorGoalId], foreignColumns: [table.organizationId, table.id] }),
  unique('goals_goal_code_unique').on(table.organizationId, table.code),
  index('goals_goal_batch_idx').on(table.organizationId, table.batchId),
  index('goals_goal_cycle_idx').on(table.organizationId, table.cycleId),
  index('goals_goal_owner_person_idx').on(table.organizationId, table.ownerPersonId),
  check('goals_goal_owner_check', sql`(${table.ownerKind} = 'organization' and ${table.ownerUnitId} is null and ${table.ownerRelationshipId} is null) or (${table.ownerKind} = 'org_unit' and ${table.ownerUnitId} is not null and ${table.ownerRelationshipId} is null) or (${table.ownerKind} = 'relationship' and ${table.ownerRelationshipId} is not null and ${table.ownerPersonId} is not null and ${table.ownerLegalEntityId} is not null)`),
  check('goals_goal_accountable_check', sql`${table.ownerKind} = 'relationship' or ${table.accountableRelationshipId} is not null`),
  check('goals_goal_dates_check', sql`${table.startsOn} <= ${table.dueOn}`),
]);

export const goalsKeyResult = tenantTable('goals_key_result', {
  code: text('code'),
  version: integer('version').notNull().default(1),
  goalId: idColumn('goal_id').notNull(),
  position: integer('position').notNull(),
  title: classified(text('title').notNull(), 'performance'),
  kind: enumColumn('kind', KEY_RESULT_KINDS).notNull(),
  direction: enumColumn('direction', DIRECTIONS),
  unitLabel: classified(text('unit_label'), 'performance'),
  currency: text('currency'),
  startValue: classified(text('start_value'), 'performance'),
  targetValue: classified(text('target_value'), 'performance'),
  bound: enumColumn('bound', BOUNDS),
  lowerValue: classified(text('lower_value'), 'performance'),
  upperValue: classified(text('upper_value'), 'performance'),
  observationCadence: enumColumn('observation_cadence', OBSERVATION_CADENCES),
  milestones: classified(jsonb('milestones').$type<readonly Milestone[]>().notNull().default(sql`'[]'::jsonb`), 'performance'),
  /** A decimal string; Key Results of a goal weigh equally by default. */
  weight: text('weight').notNull().default('1'),
  source: enumColumn('source', KEY_RESULT_SOURCES).notNull().default('update'),
  indicatorId: idColumn('indicator_id'),
  bindingMode: enumColumn('binding_mode', BINDING_MODES),
  sourceGoalId: idColumn('source_goal_id'),
  pace: boolean('pace').notNull().default(true),
  state: enumColumn('state', KEY_RESULT_STATES).notNull().default('active'),
  droppedOn: localDateColumn('dropped_on'),
  dropReason: classified(text('drop_reason'), 'performance'),
  reporterRelationshipId: idColumn('reporter_relationship_id'),
  reporterPersonId: idColumn('reporter_person_id'),
  reporterSince: localDateColumn('reporter_since'),
}, (table, { reference }) => [
  reference(table.goalId, goalsGoal),
  unique('goals_key_result_code_unique').on(table.organizationId, table.goalId, table.code),
  index('goals_key_result_goal_idx').on(table.organizationId, table.goalId),
  index('goals_key_result_reporter_idx').on(table.organizationId, table.reporterPersonId),
]);

export const goalsContributor = tenantTable('goals_contributor', {
  goalId: idColumn('goal_id').notNull(),
  relationshipId: idColumn('relationship_id'),
  personId: idColumn('person_id'),
  unitId: idColumn('unit_id'),
  validFrom: localDateColumn('valid_from').notNull(),
  validTo: localDateColumn('valid_to'),
}, (table, { reference }) => [
  reference(table.goalId, goalsGoal),
  index('goals_contributor_goal_idx').on(table.organizationId, table.goalId),
  index('goals_contributor_person_idx').on(table.organizationId, table.personId),
  check('goals_contributor_kind_check', sql`(${table.relationshipId} is not null and ${table.personId} is not null and ${table.unitId} is null) or (${table.unitId} is not null and ${table.relationshipId} is null and ${table.personId} is null)`),
]);

export const goalsNamedViewer = tenantTable('goals_named_viewer', {
  goalId: idColumn('goal_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  validFrom: localDateColumn('valid_from').notNull(),
  validTo: localDateColumn('valid_to'),
}, (table, { reference }) => [
  reference(table.goalId, goalsGoal),
  index('goals_named_viewer_person_idx').on(table.organizationId, table.personId),
]);

export const goalsGoalDefinition = timelineTable('goals_goal_definition', {
  definition: classified(jsonb('definition').$type<Definition>().notNull(), 'performance'),
}, (table, { reference }) => [reference(table.subjectId, goalsGoal)]);

export interface PlanSnapshot {
  readonly goals: readonly { readonly id: string; readonly definition: Definition }[];
  readonly activate: readonly string[];
  readonly revision?: { readonly goalId: string; readonly effectiveOn: string; readonly reason: string; readonly kind: 'change' | 'correction'; readonly cancel?: true };
}

export const goalsPlanVersion = tenantTable('goals_plan_version', {
  planId: idColumn('plan_id').notNull(),
  number: integer('number').notNull(),
  contentHash: text('content_hash').notNull(),
  submittedBy: classified(text('submitted_by').notNull(), 'directory'),
  snapshot: classified(jsonb('snapshot').$type<PlanSnapshot>().notNull(), 'performance'),
}, (table, { reference }) => [
  reference(table.planId, goalsPlan),
  unique('goals_plan_version_number_unique').on(table.organizationId, table.planId, table.number),
]);
