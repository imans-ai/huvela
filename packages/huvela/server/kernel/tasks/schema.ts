/**
 * Tables of the `tasks` kernel module, in the `huvela` schema (ADR 0007, ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `task_template_version`: one immutable version of a Task Template: its items (owner rule,
 *   deadline relative to the anchor, required evidence, dependencies) and the fallback owner.
 * - `task_list`: a Checklist, started from one template version for an anchor date, or opened by an
 *   area from a definition it resolved (stored on the Checklist) for named anchors, for a context
 *   (the area's record it belongs to, with its Person, relationship and Legal Entity anchors). It
 *   keeps the version or definition it started from, the area that opened it, its anchors, the
 *   process participants (bound at the start or later) and the time zone its deadlines are read
 *   in; a hidden Checklist sends nothing until it is released.
 * - `task`: one Task of a Checklist, frozen when the Checklist started or when the area added it:
 *   its title, owners, due day (with the calendar versions it was computed with, and the first due
 *   day it had), required evidence and dependencies; then the evidence it was completed with, by
 *   whom, on whose behalf and when, or the waiver or cancellation that closed it.
 */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, subjectColumns, tenantTable, timeZoneColumn } from '../../db/schema/columns';
import type { DatasetPin } from '../country';
import type { Id } from '../ids';
import {
  type ChecklistDefinition, type Evidence, type EvidenceRequirement, type Owner, type OwnerRule, TASK_ORIGINS, TASK_STATES, type TaskDue, type TaskTemplateDefinition,
  WAIVER_REASON_CLASSES,
} from './domain/checklist';

/** The states of a Checklist: open until every Task is done, waived or cancelled, or cancelled by its area. */
export const LIST_STATES = ['open', 'done', 'cancelled'] as const;
export type ListState = (typeof LIST_STATES)[number];

/** How a Task's owners were found when the Checklist started, or after a reassignment. */
export const OWNED_VIA = ['rule', 'fallback', 'none', 'reassigned'] as const;
export type OwnedVia = (typeof OWNED_VIA)[number];

/** The process participants an area names, by role (`newcomer`, `buddy`, `reviewers`). */
export type Participants = Readonly<Record<string, readonly Owner[]>>;

export const taskTemplateVersion = tenantTable('task_template_version', {
  /** The template's key (`people.onboarding`). */
  templateKey: text('template_key').notNull(),
  /** 1, 2, 3… per key. */
  number: integer('number').notNull(),
  /** The template's name as the administrator wrote it. */
  name: text('name').notNull(),
  /** A copy key that replaces the name, for templates in code. */
  nameKey: text('name_key'),
  definition: jsonb('definition').$type<TaskTemplateDefinition>().notNull(),
  /** A digest of the definition, so publishing the same template again changes nothing. */
  definitionHash: text('definition_hash').notNull(),
  note: text('note'),
  /** The Host User who published it; null when code or a job did. */
  publishedBy: classified(text('published_by'), 'directory'),
}, table => [
  unique('task_template_version_number_unique').on(table.organizationId, table.templateKey, table.number),
]);

export const taskList = tenantTable('task_list', {
  /** The template version it started from; none for a Checklist opened from a resolved definition. */
  templateVersionId: idColumn('template_version_id'),
  /** The template's key, or the resolved definition's. */
  templateKey: text('template_key').notNull(),
  /** The definition an area resolved for this run, when it was not started from a template version. */
  definition: jsonb('definition').$type<ChecklistDefinition>(),
  /** The area that opened it from a resolved definition, and its own reference (a Journey). */
  originArea: text('origin_area'),
  originRef: text('origin_ref'),
  /** The area's record the Checklist belongs to, with its anchors. */
  ...subjectColumns(),
  /** The date the deadlines count from (a start date, the day a break-glass opened); the earliest of its anchors. */
  anchor: localDateColumn('anchor').notNull(),
  /** The named anchors (`anchor` alone for a template's Checklist): a LocalDate or an Instant each. */
  anchors: jsonb('anchors').$type<Readonly<Record<string, string>>>().notNull().default({}),
  /** A hidden Checklist shows in no Inbox and sends no notification until it is released. */
  hidden: boolean('hidden').notNull().default(false),
  releasedAt: instantColumn('released_at'),
  participants: classified(jsonb('participants').$type<Participants>().notNull(), 'directory'),
  /** The zone overdue is read in: the subject's place of work, else its Legal Entity's, else UTC. */
  timeZone: timeZoneColumn('time_zone').notNull(),
  state: enumColumn('state', LIST_STATES).notNull(),
  startedBy: classified(text('started_by'), 'directory'),
  startedAt: instantColumn('started_at').notNull(),
  closedAt: instantColumn('closed_at'),
  cancelReason: text('cancel_reason'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.templateVersionId, taskTemplateVersion),
  index('task_list_subject_idx').on(table.organizationId, table.subjectKind, table.subjectId),
  index('task_list_person_idx').on(table.organizationId, table.personId, table.state),
]);

export const task = tenantTable('task', {
  listId: idColumn('list_id').notNull(),
  /** The template item's key. */
  itemKey: text('item_key').notNull(),
  /** The item's place in the template or definition (after it, for a Task added later). */
  position: integer('position').notNull(),
  /** Planned when the Checklist started, or added to it later with a reason. */
  origin: enumColumn('origin', TASK_ORIGINS).notNull().default('planned'),
  addedReason: text('added_reason'),
  /** The Task's place in dependency order. */
  sequence: integer('sequence').notNull(),
  title: text('title').notNull(),
  titleKey: text('title_key'),
  description: text('description'),
  ownerRule: jsonb('owner_rule').$type<OwnerRule>().notNull(),
  ownedVia: enumColumn('owned_via', OWNED_VIA).notNull(),
  /** Who may complete it; any one of them. Empty when nobody resolved and nobody reassigned it yet. */
  owners: classified(jsonb('owners').$type<readonly Owner[]>().notNull(), 'directory'),
  dueRule: jsonb('due_rule').$type<TaskDue | null>(),
  dueOn: localDateColumn('due_on'),
  /** The first due day it had, kept when it is rescheduled, so a postponement never hides a missed day. */
  originalDueOn: localDateColumn('original_due_on'),
  /** The dataset versions and Organization days the due day was computed with. */
  dueBasis: jsonb('due_basis').$type<{ versions: readonly DatasetPin[]; organizationDays: readonly Id[] } | null>(),
  requirement: jsonb('requirement').$type<EvidenceRequirement>().notNull(),
  dependsOn: jsonb('depends_on').$type<readonly string[]>().notNull(),
  /** The reference an area linked as the evidence to wait for (an Acceptance or document request, an admission). */
  expected: jsonb('expected').$type<Evidence | null>(),
  state: enumColumn('state', TASK_STATES).notNull(),
  /** The evidence it was completed with. */
  evidence: classified(jsonb('evidence').$type<Evidence | null>(), 'employment'),
  completedAt: instantColumn('completed_at'),
  completedByUserId: classified(text('completed_by_user_id'), 'directory'),
  completedByPersonId: classified(idColumn('completed_by_person_id'), 'directory'),
  /** The owner without a Host User it was completed for, by the user who completed it (`completeOnBehalf`). */
  onBehalfOfPersonId: classified(idColumn('on_behalf_of_person_id'), 'directory'),
  onBehalfNote: classified(text('on_behalf_note'), 'employment'),
  /** When and by whom it was waived or cancelled. */
  closedAt: instantColumn('closed_at'),
  closedByUserId: classified(text('closed_by_user_id'), 'directory'),
  closedByPersonId: classified(idColumn('closed_by_person_id'), 'directory'),
  waiverReasonClass: enumColumn('waiver_reason_class', WAIVER_REASON_CLASSES),
  /** The waiver's note, or the reason it was cancelled. */
  closureNote: classified(text('closure_note'), 'employment'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.listId, taskList),
  unique('task_item_unique').on(table.organizationId, table.listId, table.itemKey),
  index('task_sequence_idx').on(table.organizationId, table.listId, table.sequence),
  index('task_state_idx').on(table.organizationId, table.state, table.dueOn),
]);

/** Whether a stored owner list names a Person or a Host User (`owners @> '[{...}]'`). */
export function ownedBy(owner: { personId: Id | null; userId: string | null }) {
  const terms = [
    ...(owner.personId ? [sql`${task.owners} @> ${JSON.stringify([{ personId: owner.personId }])}::jsonb`] : []),
    ...(owner.userId ? [sql`${task.owners} @> ${JSON.stringify([{ userId: owner.userId }])}::jsonb`] : []),
  ];
  return terms.length === 0 ? null : sql`(${sql.join(terms, sql` or `)})`;
}
