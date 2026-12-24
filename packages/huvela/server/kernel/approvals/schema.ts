/**
 * Tables of the `approvals` kernel module, in the `huvela` schema (ADR 0007, ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `approval_route_version`: one immutable version of an Approval Route for a Request Type. The
 *   default route in code is stored as variant `default` the first time a case uses it, so every
 *   case points at the exact route it started with; an Organization's Route Variants are numbered
 *   versions, chosen by their conditions in `priority` order. Retiring a variant is a new version.
 * - `approval_case`: one request for a decision on a revision of an area's record (its subject),
 *   with the typed facts the area gave, the route version, the state, the active stage and the
 *   round (a material amendment starts a new round), and the persons it excludes from deciding.
 *   At most one open case per subject.
 * - `approval_step`: one person's part in a stage of a round: the seat's rule, who was resolved
 *   when the stage activated (a Person, a Host User, or both), the state, the due date and the
 *   calendar versions it was computed with.
 * - `approval_decision`: a decision as evidence, immutable: who decided (and for whom, as a
 *   Substitute), on which revision and version of the case, with what outcome and reason. A
 *   decision of an earlier round is superseded, never changed.
 * - `approver_substitute`: a dated stand-in for an approver, for every Request Type or some.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, subjectColumns, tenantTable } from '../../db/schema/columns';
import type { DatasetPin } from '../country';
import type { Id } from '../ids';
import { OUTCOMES } from './domain/cases';
import type { ApproverRule, Condition, Facts, RouteDefinition } from './domain/routes';

/** The states of an Approval Case (ADR 0007). `pending` and `returned` are open. */
export const CASE_STATES = ['pending', 'returned', 'approved', 'rejected', 'withdrawn', 'expired', 'cancelled'] as const;
export type CaseState = (typeof CASE_STATES)[number];
export const OPEN_CASE_STATES = ['pending', 'returned'] as const satisfies readonly CaseState[];

/**
 * The segments the cases page counts and filters by, disjoint so they add up: `open` (pending or
 * returned, neither blocked nor overdue), `blocked` (open, its stage resolved to nobody), `overdue`
 * (open, not blocked, a step of its active stage waiting past its due day) and `closed_this_month`
 * (decided, withdrawn, expired or cancelled since the first of the month). Days are the
 * Organization's approvals day (UTC).
 */
export const CASE_SEGMENTS = ['open', 'blocked', 'overdue', 'closed_this_month'] as const;
export type CaseSegment = (typeof CASE_SEGMENTS)[number];

/** How a step came to be. */
export const STEP_KINDS = ['approver', 'fallback', 'escalation', 'sole_authority', 'reassigned'] as const;
export type StepKind = (typeof STEP_KINDS)[number];

/** The states of a step. `not_needed`: the seat or stage was decided by others; `removed`: re-resolution or reassignment took it away. */
export const STEP_STATES = ['pending', 'approved', 'rejected', 'returned', 'not_needed', 'superseded', 'removed', 'withdrawn'] as const;
export type StepState = (typeof STEP_STATES)[number];

/** In what capacity a decision was made. */
export const ACTED_AS = ['approver', 'substitute', 'sole_authority'] as const;
export type ActedAs = (typeof ACTED_AS)[number];

const column = (name: string) => sql`${sql.identifier(name)}`;

export const approvalRouteVersion = tenantTable('approval_route_version', {
  /** The Request Type's key (`people.job_change`). */
  requestType: text('request_type').notNull(),
  /** `default` for the route in code; the variant's key otherwise. */
  variant: text('variant').notNull(),
  /** 1, 2, 3… per variant. */
  number: integer('number').notNull(),
  /** The variant's name as the administrator wrote it; null for the default. */
  name: text('name'),
  /** Lower first when several variants match. */
  priority: integer('priority').notNull().default(0),
  /** When the variant applies; empty for the default. */
  conditions: jsonb('conditions').$type<readonly Condition[]>().notNull(),
  definition: jsonb('definition').$type<RouteDefinition>().notNull(),
  /** A digest of the definition, so the default route is stored once per change in code. */
  definitionHash: text('definition_hash').notNull(),
  /** A retired variant no longer matches new cases. */
  retired: boolean('retired').notNull().default(false),
  note: text('note'),
  /** The Host User who published it; null for the default route in code. */
  publishedBy: classified(text('published_by'), 'directory'),
}, table => [
  unique('approval_route_version_number_unique').on(table.organizationId, table.requestType, table.variant, table.number),
]);

export const approvalCase = tenantTable('approval_case', {
  requestType: text('request_type').notNull(),
  ...subjectColumns(),
  /** The Employment Relationships of a batch case (a Movement Batch); null otherwise. */
  members: jsonb('members').$type<readonly Id[]>(),
  /** The area's revision of its record that the decisions are about. */
  revision: text('revision').notNull(),
  facts: jsonb('facts').$type<Facts>().notNull(),
  routeVersionId: idColumn('route_version_id').notNull(),
  state: enumColumn('state', CASE_STATES).notNull(),
  /** 1, then one more for every material amendment; decisions of earlier rounds are superseded. */
  round: integer('round').notNull().default(1),
  /** The route index of the active stage; null once the case is closed. */
  stageIndex: integer('stage_index'),
  /** The active stage resolved to nobody: it waits for a reassignment and surfaces in the cases list. */
  blocked: boolean('blocked').notNull().default(false),
  requesterUserId: classified(text('requester_user_id'), 'directory'),
  requesterPersonId: classified(idColumn('requester_person_id'), 'directory'),
  /**
   * The persons who may never decide the case: those the area named when it opened or amended it,
   * with those its Request Type computed then from the subject and revision.
   */
  excludedPersons: classified(jsonb('excluded_persons').$type<readonly Id[]>().notNull().default([]), 'directory'),
  openedAt: instantColumn('opened_at').notNull(),
  resolvedAt: instantColumn('resolved_at'),
  /** The day the case expires if still open (from the route's expiry rule). */
  expiresOn: localDateColumn('expires_on'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.routeVersionId, approvalRouteVersion),
  uniqueIndex('approval_case_open_subject_unique')
    .on(table.organizationId, table.requestType, table.subjectKind, table.subjectId)
    .where(sql`${column('state')} in ('pending', 'returned')`),
  index('approval_case_state_idx').on(table.organizationId, table.state, table.openedAt),
]);

export const approvalStep = tenantTable('approval_step', {
  caseId: idColumn('case_id').notNull(),
  round: integer('round').notNull(),
  /** The stage's index in the route version. */
  stageIndex: integer('stage_index').notNull(),
  stageKey: text('stage_key').notNull(),
  /** The seat's index in the stage; the fallback, escalation and sole-authority seats come after the stage's own. */
  seat: integer('seat').notNull(),
  /** The approver rule the step was resolved from. */
  rule: jsonb('rule').$type<ApproverRule>().notNull(),
  kind: enumColumn('kind', STEP_KINDS).notNull(),
  approverPersonId: classified(idColumn('approver_person_id'), 'directory'),
  approverUserId: classified(text('approver_user_id'), 'directory'),
  state: enumColumn('state', STEP_STATES).notNull(),
  activatedAt: instantColumn('activated_at').notNull(),
  dueOn: localDateColumn('due_on'),
  /** The dataset versions and Organization days the due date was computed with. */
  dueBasis: jsonb('due_basis').$type<{ versions: readonly DatasetPin[]; organizationDays: readonly Id[] } | null>(),
  settledAt: instantColumn('settled_at'),
}, (table, { reference }) => [
  reference(table.caseId, approvalCase),
  check('approval_step_approver_check', sql`${column('approver_person_id')} is not null or ${column('approver_user_id')} is not null`),
  index('approval_step_case_idx').on(table.organizationId, table.caseId, table.round, table.stageIndex),
  index('approval_step_person_idx').on(table.organizationId, table.approverPersonId, table.state),
  index('approval_step_user_idx').on(table.organizationId, table.approverUserId, table.state),
]);

export const approvalDecision = tenantTable('approval_decision', {
  caseId: idColumn('case_id').notNull(),
  stepId: idColumn('step_id').notNull(),
  round: integer('round').notNull(),
  /** The area's revision the decision is about. */
  caseRevision: text('case_revision').notNull(),
  /** The case's version the decider saw. */
  caseVersion: integer('case_version').notNull(),
  outcome: enumColumn('outcome', OUTCOMES).notNull(),
  /** The reason, or the requester's statement for a sole-authority decision. */
  comment: text('comment'),
  actorUserId: classified(text('actor_user_id'), 'directory'),
  actorPersonId: classified(idColumn('actor_person_id'), 'directory'),
  actedAs: enumColumn('acted_as', ACTED_AS).notNull(),
  /** The approver a Substitute decided for. */
  onBehalfOfPersonId: classified(idColumn('on_behalf_of_person_id'), 'directory'),
  decidedAt: instantColumn('decided_at').notNull(),
}, (table, { reference }) => [
  reference(table.caseId, approvalCase),
  reference(table.stepId, approvalStep),
  index('approval_decision_case_idx').on(table.organizationId, table.caseId),
]);

export const approverSubstitute = tenantTable('approver_substitute', {
  approverPersonId: classified(idColumn('approver_person_id').notNull(), 'directory'),
  substitutePersonId: classified(idColumn('substitute_person_id').notNull(), 'directory'),
  from: localDateColumn('from_date').notNull(),
  to: localDateColumn('to_date').notNull(),
  /** null: every Request Type. */
  requestTypes: jsonb('request_types').$type<readonly string[]>(),
  reason: text('reason'),
  createdBy: classified(text('created_by').notNull(), 'directory'),
  endedAt: instantColumn('ended_at'),
  endedBy: classified(text('ended_by'), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  check('approver_substitute_period_check', sql`${column('to_date')} >= ${column('from_date')}`),
  check('approver_substitute_other_check', sql`${column('approver_person_id')} <> ${column('substitute_person_id')}`),
  index('approver_substitute_approver_idx').on(table.organizationId, table.approverPersonId),
  index('approver_substitute_substitute_idx').on(table.organizationId, table.substitutePersonId),
]);
