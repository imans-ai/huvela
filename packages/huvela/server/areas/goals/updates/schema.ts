/**
 * Tables of operation group `updates` of the `goals` area, in the `huvela` schema (ADR 0013),
 * prefixed `goals_`. Re-exported by the area's `schema.ts`. Every one is immutable (migration
 * `0841`): a correction is a new row that names the one it supersedes.
 *
 * - `goals_update`: a Goal Update: the date it speaks of (`as_of`), when it was recorded, its
 *   author, who it was recorded for when someone else recorded it, the declared status, a note in
 *   three optional parts, and the update it corrects with the reason.
 * - `goals_reading`: a Reading of a Key Result entered in an update: a value (a decimal string), the
 *   milestones done, or whether a binary line is done.
 * - `goals_update_evidence`: a plain link given as evidence, stored as text and never fetched.
 * - `goals_handover_note`: the one note a previous manager leaves on a goal after a change of
 *   manager, within 30 days.
 *
 * About a person goal they are Data Class `performance` (ADR 0114); about a collective goal they
 * are business records with the same columns. Persons and relationships belong to other modules:
 * their ids carry no foreign key.
 */
import { sql } from 'drizzle-orm';
import { boolean, index, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { goalsGoal, goalsKeyResult } from '../plans/schema';
import { DECLARED_STATUSES } from './domain/update';

const column = (name: string) => sql.identifier(name);

export const goalsUpdate = tenantTable('goals_update', {
  goalId: idColumn('goal_id').notNull(),
  asOf: localDateColumn('as_of').notNull(),
  recordedAt: instantColumn('recorded_at').notNull(),
  authorPersonId: idColumn('author_person_id'),
  authorRelationshipId: idColumn('author_relationship_id'),
  /** The Person the update was recorded for, when its author is not the goal's owner or Accountable. */
  onBehalfOfPersonId: idColumn('on_behalf_of_person_id'),
  status: classified(enumColumn('status', DECLARED_STATUSES), 'performance'),
  noteProgress: classified(text('note_progress'), 'performance'),
  noteObstacles: classified(text('note_obstacles'), 'performance'),
  noteNext: classified(text('note_next'), 'performance'),
  supersedesUpdateId: idColumn('supersedes_update_id'),
  reason: classified(text('reason'), 'performance'),
}, (table, { reference }) => [
  reference(table.goalId, goalsGoal),
  index('goals_update_goal_idx').on(table.organizationId, table.goalId),
  uniqueIndex('goals_update_supersedes_unique').on(table.organizationId, table.supersedesUpdateId).where(sql`${column('supersedes_update_id')} is not null`),
]);

export const goalsReading = tenantTable('goals_reading', {
  goalId: idColumn('goal_id').notNull(),
  updateId: idColumn('update_id').notNull(),
  keyResultId: idColumn('key_result_id').notNull(),
  asOf: localDateColumn('as_of').notNull(),
  value: classified(text('value'), 'performance'),
  milestonesDone: classified(jsonb('milestones_done').$type<readonly string[]>(), 'performance'),
  done: classified(boolean('done'), 'performance'),
}, (table, { reference }) => [
  reference(table.updateId, goalsUpdate),
  reference(table.keyResultId, goalsKeyResult),
  index('goals_reading_goal_idx').on(table.organizationId, table.goalId),
]);

export const goalsUpdateEvidence = tenantTable('goals_update_evidence', {
  updateId: idColumn('update_id').notNull(),
  url: classified(text('url').notNull(), 'performance'),
  label: classified(text('label'), 'performance'),
}, (table, { reference }) => [
  reference(table.updateId, goalsUpdate),
]);

export const goalsHandoverNote = tenantTable('goals_handover_note', {
  goalId: idColumn('goal_id').notNull(),
  authorPersonId: idColumn('author_person_id').notNull(),
  authorRelationshipId: idColumn('author_relationship_id').notNull(),
  recordedAt: instantColumn('recorded_at').notNull(),
  text: classified(text('text').notNull(), 'performance'),
}, (table, { reference }) => [
  reference(table.goalId, goalsGoal),
  uniqueIndex('goals_handover_note_author_unique').on(table.organizationId, table.goalId, table.authorPersonId),
]);
