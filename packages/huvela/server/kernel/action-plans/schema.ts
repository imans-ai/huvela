/**
 * Tables of the `action-plans` kernel module, in the `huvela` schema (ADR 0013), prefixed
 * `action_plans_`. Re-exported by `server/db/schema/index.ts`. Only this module reads or writes
 * them (ADR 0172).
 *
 * - `action_plans_plan`: one Action Plan of one Origin Kind: the origin's reference (an id of the
 *   area's own record, keyed by which the area keeps the finding's fields), the title, the scope
 *   (the Organization, a Legal Entity or a unit), the owner, the dates, the state and the reason it
 *   was not pursued or cancelled, the Data Class and retention rule of its Origin Kind as they were
 *   when it was drafted, and the time zone its actions fall due in.
 * - `action_plans_action`: one action of a plan, with its owner and due date (the first one kept
 *   when rescheduled), its state, and the Checklist and Task of the `tasks` kernel that back it.
 * - `action_plans_update`: a Plan Update: a dated progress entry, `on_track`, `at_risk` or
 *   `off_track`, with a note. Append-only: no command changes one; only a merge of two Persons
 *   re-points who recorded it.
 *
 * The unit, the Legal Entity, the Persons and the `tasks` records are checked through their
 * modules' entry points and carry no foreign key (the `tasks` tables are in the kernel's range but
 * another module's schema, and the people and org tables are in a higher range).
 */
import { index, integer, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable, timeZoneColumn } from '../../db/schema/columns';

/** The states of an Action Plan (ADR 0172): `draft → active → completed | not_pursued | cancelled`. */
export const PLAN_STATES = ['draft', 'active', 'completed', 'not_pursued', 'cancelled'] as const;
export type PlanState = (typeof PLAN_STATES)[number];

/** How a plan ends. */
export const PLAN_OUTCOMES = ['completed', 'not_pursued', 'cancelled'] as const;
export type PlanOutcome = (typeof PLAN_OUTCOMES)[number];

/** What a plan is about: the whole Organization, one Legal Entity or one unit. */
export const SCOPE_KINDS = ['organization', 'legal_entity', 'unit'] as const;
export type ScopeKind = (typeof SCOPE_KINDS)[number];

/** The states of an action: open until it is done or dropped. */
export const ACTION_STATES = ['open', 'done', 'dropped'] as const;
export type ActionState = (typeof ACTION_STATES)[number];

/** The progress a Plan Update records. */
export const UPDATE_STATUSES = ['on_track', 'at_risk', 'off_track'] as const;
export type UpdateStatus = (typeof UPDATE_STATUSES)[number];

export const actionPlansPlan = tenantTable('action_plans_plan', {
  /** The registered Origin Kind (`climate.round`). */
  originKind: text('origin_kind').notNull(),
  /** The origin's own reference (its record's id). */
  originRef: text('origin_ref').notNull(),
  title: classified(text('title').notNull(), 'employment'),
  scopeKind: enumColumn('scope_kind', SCOPE_KINDS).notNull(),
  legalEntityId: idColumn('legal_entity_id'),
  unitId: idColumn('unit_id'),
  ownerPersonId: classified(idColumn('owner_person_id').notNull(), 'directory'),
  startsOn: localDateColumn('starts_on'),
  dueOn: localDateColumn('due_on'),
  state: enumColumn('state', PLAN_STATES).notNull(),
  /** Why it was not pursued (required) or cancelled (optional). */
  closeReason: classified(text('close_reason'), 'employment'),
  /** The Origin Kind's Data Class and retention rule when the plan was drafted. */
  dataClass: text('data_class').notNull(),
  retention: text('retention').notNull(),
  /** The zone its actions fall due in: its Legal Entity's, else UTC. */
  timeZone: timeZoneColumn('time_zone').notNull(),
  draftedByUserId: text('drafted_by_user_id'),
  activatedAt: instantColumn('activated_at'),
  closedAt: instantColumn('closed_at'),
  closedByUserId: text('closed_by_user_id'),
  version: integer('version').notNull().default(1),
}, table => [
  index('action_plans_plan_origin_idx').on(table.organizationId, table.originKind, table.originRef),
  index('action_plans_plan_owner_idx').on(table.organizationId, table.ownerPersonId),
]);

export const actionPlansAction = tenantTable('action_plans_action', {
  planId: idColumn('plan_id').notNull(),
  title: classified(text('title').notNull(), 'employment'),
  ownerPersonId: classified(idColumn('owner_person_id').notNull(), 'directory'),
  dueOn: localDateColumn('due_on').notNull(),
  /** The due date it had first: a reschedule never hides that it moved. */
  originalDueOn: localDateColumn('original_due_on').notNull(),
  state: enumColumn('state', ACTION_STATES).notNull(),
  dropReason: classified(text('drop_reason'), 'employment'),
  /** Its order in the plan. */
  position: integer('position').notNull(),
  /** The Checklist and Task of the `tasks` kernel that ask the owner to do it. */
  checklistId: idColumn('checklist_id').notNull(),
  taskId: idColumn('task_id').notNull(),
  /** When its owner completed the Task, for an Origin Kind whose Tasks do not complete actions. */
  taskDoneAt: instantColumn('task_done_at'),
  closedAt: instantColumn('closed_at'),
  closedByUserId: text('closed_by_user_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.planId, actionPlansPlan),
  index('action_plans_action_plan_idx').on(table.organizationId, table.planId),
  index('action_plans_action_owner_idx').on(table.organizationId, table.ownerPersonId),
  index('action_plans_action_task_idx').on(table.organizationId, table.taskId),
]);

export const actionPlansUpdate = tenantTable('action_plans_update', {
  planId: idColumn('plan_id').notNull(),
  status: enumColumn('status', UPDATE_STATUSES).notNull(),
  note: classified(text('note').notNull(), 'employment'),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedByUserId: text('recorded_by_user_id'),
  recordedByPersonId: classified(idColumn('recorded_by_person_id'), 'directory'),
}, (table, { reference }) => [
  reference(table.planId, actionPlansPlan),
  index('action_plans_update_plan_idx').on(table.organizationId, table.planId, table.recordedAt),
]);
