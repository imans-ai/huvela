/**
 * Tables of the `recognition` area, in the `huvela` schema (ADR 0013), prefixed `recognition_`.
 * Re-exported by `server/db/schema/index.ts`. Only this module reads or writes them. Migration
 * `0930`.
 *
 * - `recognition_recognition`: one Recognition: its author, the Company Value it cites (the code
 *   and the label shown at the time), the message, the requested audience and its state. The
 *   message is cleared 90 days after the Recognition left every screen (the item clock
 *   `recognition.removed_text`); the moderation fact stays.
 * - `recognition_recipient`: each recipient's part, with the publication state their preference
 *   or their answer gave it.
 * - `recognition_report`: a report about a Recognition and the moderator's decision on it.
 * - `recognition_preference`: what a Person chose about the Recognitions they receive and their
 *   work anniversary.
 * - `recognition_settings`: the Organization's settings (one row, written on the first save).
 *
 * Nothing here is effective-dated: Recognitions are dated events, not facts with history. Person ids
 * are the people area's rows and carry no foreign key (ADR 0013).
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../db/schema/columns';
import {
  ANNIVERSARY_DISPLAYS, CELEBRATION_SCOPES, PART_STATES, PREFERENCES, RECOGNITION_STATES, REPORT_DECISIONS, REPORT_REASONS, REPORT_STATES,
  REQUESTED_AUDIENCES,
} from './domain/model';

/** A Catalog item's labels by data locale, as the Catalog gives them. */
type ValueLabels = Readonly<Record<string, string>>;

export const recognitionRecognition = tenantTable('recognition_recognition', {
  ...classified({
    authorPersonId: idColumn('author_person_id').notNull(),
    /** `null` once the 90-day clock of a removed Recognition disposed of it. */
    message: text('message'),
  }, 'internal_content'),
  /** The Company Value cited; `null` when the Organization had none. */
  valueCode: text('value_code'),
  /** The value's labels as shown when the Recognition was given (a rename is not copied back). */
  valueLabels: jsonb('value_labels').$type<ValueLabels>(),
  valueLabelKey: text('value_label_key'),
  audience: enumColumn('audience', REQUESTED_AUDIENCES).notNull(),
  /** When it was given, on the command's clock (the demo writes the story's past). */
  givenAt: instantColumn('given_at').notNull(),
  state: enumColumn('state', RECOGNITION_STATES).notNull().default('active'),
  /** When it became public, the first time; `null` while it never was. */
  publishedAt: instantColumn('published_at'),
  /** When it left every screen: withdrawn, hidden by a recipient or by a moderator. */
  removedAt: instantColumn('removed_at'),
  /** A moderator's reason for hiding it, kept after the message is disposed of. */
  moderationReason: text('moderation_reason'),
  moderatedBy: text('moderated_by'),
  version: integer('version').notNull().default(1),
}, table => [
  index('recognition_recognition_author_idx').on(table.organizationId, table.authorPersonId, table.givenAt),
  index('recognition_recognition_given_idx').on(table.organizationId, table.givenAt),
]);

export const recognitionRecipient = tenantTable('recognition_recipient', {
  recognitionId: idColumn('recognition_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'internal_content'),
  publication: enumColumn('publication', PART_STATES).notNull(),
  decidedAt: instantColumn('decided_at'),
}, (table, { reference }) => [
  reference(table.recognitionId, recognitionRecognition),
  unique('recognition_recipient_unique').on(table.organizationId, table.recognitionId, table.personId),
  index('recognition_recipient_person_idx').on(table.organizationId, table.personId),
]);

export const recognitionReport = tenantTable('recognition_report', {
  recognitionId: idColumn('recognition_id').notNull(),
  reporterPersonId: classified(idColumn('reporter_person_id'), 'internal_content'),
  reason: enumColumn('reason', REPORT_REASONS).notNull(),
  note: classified(text('note'), 'internal_content'),
  reportedAt: instantColumn('reported_at').notNull(),
  state: enumColumn('state', REPORT_STATES).notNull().default('open'),
  decision: enumColumn('decision', REPORT_DECISIONS),
  decidedAt: instantColumn('decided_at'),
  decidedBy: text('decided_by'),
}, (table, { reference }) => [
  reference(table.recognitionId, recognitionRecognition),
  index('recognition_report_state_idx').on(table.organizationId, table.state),
]);

export const recognitionPreference = tenantTable('recognition_preference', {
  personId: classified(idColumn('person_id').notNull(), 'internal_content'),
  show: enumColumn('show', PREFERENCES),
  anniversary: enumColumn('anniversary', ANNIVERSARY_DISPLAYS).notNull().default('shown'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('recognition_preference_person_unique').on(table.organizationId, table.personId),
]);

export const recognitionSettings = tenantTable('recognition_settings', {
  wallOn: boolean('wall_on').notNull(),
  defaultPreference: enumColumn('default_preference', PREFERENCES).notNull(),
  allowance: integer('allowance').notNull(),
  celebrationScope: enumColumn('celebration_scope', CELEBRATION_SCOPES).notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  unique('recognition_settings_organization_unique').on(table.organizationId),
]);
