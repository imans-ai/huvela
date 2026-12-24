/**
 * Tables of operation group `development` of the `performance` area,
 * in the `huvela` schema (ADR 0013), prefixed `performance_`. Re-exported by the area's
 * `schema.ts`.
 *
 * - `performance_development_plan`: a Person's Development Plan: title, optional target date, state,
 *   who drafted it and when it was accepted or activated, whether the manager activated it for a
 *   Person without a user account ("not seen by" them), and when and why it closed. The plan travels
 *   with the Person: `relationship_id` and `legal_entity_id` name the relationship in force it is
 *   placed under now (what the reporting line and Grants reach), moved when that one ends and
 *   another is in force. At most one active and one draft plan per Person.
 * - `performance_development_objective`: a competency with a target level (the current level is
 *   read live, never copied), a free text, or a reference of a kind another area registers; its
 *   state, and the released result version it was proposed from.
 * - `performance_development_action`: kind (a shipped code or a contributed `<module>.<name>`
 *   key), title, optional objective and 70-20-10 tag, owner (`person`, `manager` resolved at every
 *   read, or a named mentor), due date, state, the contributed kind's reference, a link and a note.
 *   `person_id` repeats the plan's Person, the subject a mentor's Involvement Rule reaches.
 *
 * Persons, relationships, competencies and result versions belong to other modules or groups: no
 * foreign key to them. The content is `performance`.
 */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { ACTION_STATES, ACTION_TAGS, CANCEL_REASONS, DRAFTERS, OBJECTIVE_KINDS, OBJECTIVE_STATES, OWNER_KINDS, PLAN_STATES } from './domain/plans';

const column = (name: string) => sql.identifier(name);

export const performanceDevelopmentPlan = tenantTable('performance_development_plan', {
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  title: classified(text('title').notNull(), 'performance'),
  targetOn: classified(localDateColumn('target_on'), 'performance'),
  state: classified(enumColumn('state', PLAN_STATES).notNull().default('draft'), 'performance'),
  draftedBy: classified(enumColumn('drafted_by', DRAFTERS).notNull(), 'performance'),
  draftedByPersonId: idColumn('drafted_by_person_id').notNull(),
  acceptedAt: classified(instantColumn('accepted_at'), 'performance'),
  activatedAt: classified(instantColumn('activated_at'), 'performance'),
  /** Activated by the manager for a Person without a user account: "not seen by" them. */
  notSeenByPerson: classified(boolean('not_seen_by_person').notNull().default(false), 'performance'),
  closedOn: classified(localDateColumn('closed_on'), 'performance'),
  cancelReason: classified(enumColumn('cancel_reason', CANCEL_REASONS), 'performance'),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('performance_development_plan_active_unique').on(table.organizationId, table.personId).where(sql`${column('state')} = 'active'`),
  uniqueIndex('performance_development_plan_draft_unique').on(table.organizationId, table.personId).where(sql`${column('state')} = 'draft'`),
  index('performance_development_plan_person_idx').on(table.organizationId, table.personId),
]);

export const performanceDevelopmentObjective = tenantTable('performance_development_objective', {
  planId: idColumn('plan_id').notNull(),
  kind: classified(enumColumn('kind', OBJECTIVE_KINDS).notNull(), 'performance'),
  competencyId: classified(idColumn('competency_id'), 'performance'),
  targetLevel: classified(integer('target_level'), 'performance'),
  /** The registered reference kind (`career.target_job`) and the owner's reference. */
  referenceKind: classified(text('reference_kind'), 'performance'),
  referenceId: classified(text('reference_id'), 'performance'),
  text: classified(text('text'), 'performance'),
  state: classified(enumColumn('state', OBJECTIVE_STATES).notNull().default('open'), 'performance'),
  /** The released result version a proposal from gaps named. */
  sourceResultVersionId: classified(idColumn('source_result_version_id'), 'performance'),
  position: integer('position').notNull().default(0),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.planId, performanceDevelopmentPlan),
  index('performance_development_objective_plan_idx').on(table.organizationId, table.planId),
]);

export const performanceDevelopmentAction = tenantTable('performance_development_action', {
  planId: idColumn('plan_id').notNull(),
  personId: idColumn('person_id').notNull(),
  objectiveId: idColumn('objective_id'),
  kind: classified(text('kind').notNull(), 'performance'),
  title: classified(text('title').notNull(), 'performance'),
  tag: classified(enumColumn('tag', ACTION_TAGS), 'performance'),
  ownerKind: classified(enumColumn('owner_kind', OWNER_KINDS).notNull().default('person'), 'performance'),
  /** The named mentor; none for `person` and `manager`. */
  ownerPersonId: idColumn('owner_person_id'),
  dueOn: classified(localDateColumn('due_on'), 'performance'),
  state: classified(enumColumn('state', ACTION_STATES).notNull().default('not_started'), 'performance'),
  /** A contributed kind's reference (the Learning Item, the Certification), by which its completion is reconciled. */
  externalRef: classified(text('external_ref'), 'performance'),
  link: classified(text('link'), 'performance'),
  note: classified(text('note'), 'performance'),
  completedOn: classified(localDateColumn('completed_on'), 'performance'),
  position: integer('position').notNull().default(0),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.planId, performanceDevelopmentPlan),
  reference(table.objectiveId, performanceDevelopmentObjective),
  index('performance_development_action_plan_idx').on(table.organizationId, table.planId),
  index('performance_development_action_ref_idx').on(table.organizationId, table.kind, table.externalRef),
  index('performance_development_action_owner_idx').on(table.organizationId, table.ownerPersonId),
]);
