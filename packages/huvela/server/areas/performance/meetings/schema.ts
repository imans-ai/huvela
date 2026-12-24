/**
 * Tables of operation group `meetings` of the `performance` area, in
 * the `huvela` schema (ADR 0013), prefixed `performance_`. Re-exported by the area's `schema.ts`.
 *
 * - `performance_one_on_one_series`: a 1:1 Series between two Persons: `person_a` started it (the
 *   manager, the skip-level manager, the mentor or the colleague who proposed it), `person_b` is the
 *   other one, and the series is about `person_b`'s relationship (its Legal Entity places it for a
 *   Grant). Kind, cadence, state and why it ended; the series that follows it after a change of
 *   reporting line, and the one it shared its history with by the report's consent. `pair_key`
 *   keeps one live series per pair and kind.
 * - `performance_meeting`: one Meeting: date, optional time and zone, state, Shared Notes, and
 *   whether the manager recorded it for a Person without a user account.
 * - `performance_agenda_item`: an item either participant adds, with an optional typed reference.
 * - `performance_action_item`: an action item of the series, with an owner and a due date; it stays
 *   on the agenda until closed, and moves to the successor series when it is the report's.
 * - `performance_author_note`: one participant's own note on a Meeting, readable only by its author
 *   (ADR 0104); `about_person_id` lets a privacy export or a Legal Hold find it.
 * - `performance_handover_note`: the one note the outgoing manager writes when a series ends on a
 *   change of reporting line, shown to the report and to the new manager.
 *
 * Persons and relationships belong to other modules: no foreign key to them. The content is
 * `performance` (ADR 0104).
 */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, localTimeColumn, tenantTable, timeZoneColumn } from '../../../db/schema/columns';
import { ACTION_ITEM_STATES, AGENDA_REFERENCE_KINDS, CADENCES, END_REASONS, MEETING_STATES, SERIES_KINDS, SERIES_STATES } from './domain/series';

const column = (name: string) => sql.identifier(name);

export const performanceOneOnOneSeries = tenantTable('performance_one_on_one_series', {
  personAId: idColumn('person_a_id').notNull(),
  personBId: idColumn('person_b_id').notNull(),
  relationshipAId: classified(idColumn('relationship_a_id'), 'employment'),
  relationshipBId: idColumn('relationship_b_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  kind: classified(enumColumn('kind', SERIES_KINDS).notNull(), 'performance'),
  cadence: classified(enumColumn('cadence', CADENCES).notNull().default('biweekly'), 'performance'),
  state: classified(enumColumn('state', SERIES_STATES).notNull().default('proposed'), 'performance'),
  /** The two Persons in id order and the kind: one series that has not ended per pair and kind. */
  pairKey: text('pair_key').notNull(),
  startedOn: classified(localDateColumn('started_on').notNull(), 'performance'),
  endReason: classified(enumColumn('end_reason', END_REASONS), 'performance'),
  endedOn: classified(localDateColumn('ended_on'), 'performance'),
  predecessorId: classified(idColumn('predecessor_id'), 'performance'),
  successorId: classified(idColumn('successor_id'), 'performance'),
  /** The active series the report shared this ended series' Shared Notes with. */
  sharedWithId: classified(idColumn('shared_with_id'), 'performance'),
  sharedAt: classified(instantColumn('shared_at'), 'performance'),
  /** `learning`'s Mentoring Relationship or programme, for a `mentor` series opened through its port. */
  programmeRef: classified(text('programme_ref'), 'performance'),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('performance_one_on_one_series_live_unique').on(table.organizationId, table.pairKey).where(sql`${column('state')} <> 'ended'`),
  index('performance_one_on_one_series_a_idx').on(table.organizationId, table.personAId),
  index('performance_one_on_one_series_b_idx').on(table.organizationId, table.personBId),
]);

export const performanceMeeting = tenantTable('performance_meeting', {
  seriesId: idColumn('series_id').notNull(),
  scheduledOn: classified(localDateColumn('scheduled_on').notNull(), 'performance'),
  scheduledAt: classified(localTimeColumn('scheduled_at'), 'performance'),
  timeZone: classified(timeZoneColumn('time_zone'), 'performance'),
  state: classified(enumColumn('state', MEETING_STATES).notNull().default('planned'), 'performance'),
  sharedNotes: classified(text('shared_notes'), 'performance'),
  /** Recorded by the manager for a Person without a user account ("not seen by" them). */
  recordedByManager: classified(boolean('recorded_by_manager').notNull().default(false), 'performance'),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.seriesId, performanceOneOnOneSeries),
  index('performance_meeting_series_idx').on(table.organizationId, table.seriesId, table.scheduledOn),
]);

export const performanceAgendaItem = tenantTable('performance_agenda_item', {
  meetingId: idColumn('meeting_id').notNull(),
  addedByPersonId: idColumn('added_by_person_id').notNull(),
  text: classified(text('text').notNull(), 'performance'),
  referenceKind: classified(enumColumn('reference_kind', AGENDA_REFERENCE_KINDS), 'performance'),
  referenceId: classified(idColumn('reference_id'), 'performance'),
  done: classified(boolean('done').notNull().default(false), 'performance'),
  position: integer('position').notNull().default(0),
  updatedAt: instantColumn('updated_at').notNull(),
}, (table, { reference }) => [
  reference(table.meetingId, performanceMeeting),
  index('performance_agenda_item_meeting_idx').on(table.organizationId, table.meetingId),
]);

export const performanceActionItem = tenantTable('performance_action_item', {
  seriesId: idColumn('series_id').notNull(),
  originMeetingId: idColumn('origin_meeting_id'),
  /** The series the item was carried over from, after a change of reporting line. */
  carriedFromId: classified(idColumn('carried_from_id'), 'performance'),
  text: classified(text('text').notNull(), 'performance'),
  ownerPersonId: idColumn('owner_person_id').notNull(),
  dueOn: classified(localDateColumn('due_on'), 'performance'),
  state: classified(enumColumn('state', ACTION_ITEM_STATES).notNull().default('open'), 'performance'),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.seriesId, performanceOneOnOneSeries),
  reference(table.originMeetingId, performanceMeeting),
  index('performance_action_item_series_idx').on(table.organizationId, table.seriesId),
]);

export const performanceAuthorNote = tenantTable('performance_author_note', {
  meetingId: idColumn('meeting_id').notNull(),
  authorPersonId: idColumn('author_person_id').notNull(),
  aboutPersonId: idColumn('about_person_id').notNull(),
  body: classified(text('body').notNull(), 'performance'),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.meetingId, performanceMeeting),
  unique('performance_author_note_unique').on(table.organizationId, table.meetingId, table.authorPersonId),
  index('performance_author_note_about_idx').on(table.organizationId, table.aboutPersonId),
]);

export const performanceHandoverNote = tenantTable('performance_handover_note', {
  seriesId: idColumn('series_id').notNull(),
  authorPersonId: idColumn('author_person_id').notNull(),
  body: classified(text('body').notNull(), 'performance'),
  writtenAt: instantColumn('written_at').notNull(),
}, (table, { reference }) => [
  reference(table.seriesId, performanceOneOnOneSeries),
  unique('performance_handover_note_series_unique').on(table.organizationId, table.seriesId),
]);
