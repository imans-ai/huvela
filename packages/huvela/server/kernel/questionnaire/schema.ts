/**
 * Tables of the `questionnaire` kernel module, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only the engine reads or writes them (ADR 0009).
 *
 * - `questionnaire`: one row per key (`climate.pulse`), the thing areas publish versions of.
 * - `questionnaire_version`: the validated definition document of each published version.
 *   Immutable: the database refuses an update.
 * - `questionnaire_item`: the item index derived from a version, for SQL. Immutable.
 * - `collection`: one run of a version, in an identity mode fixed when the first response arrives
 *   (the composite reference from `response` refuses a later change), with its minimum group size,
 *   the group dimensions areas admit Respondents with, and the Data Classes of its answers and of
 *   its participation, declared by the opening area (ADR 0074). Older collections keep
 *   `performance` and `employment`, the classes every collection had then.
 * - `participation`: the admission of a Respondent to a collection, optionally about a subject
 *   (`about_kind`, `about_id`), and whether they answered: one per collection, Respondent and
 *   subject. It holds no key to the response. Its group values are cleared when the answer is
 *   stored.
 * - `response`: one submitted response, pinning its version and repeating its admission's subject.
 *   In an anonymous collection it has no Respondent and no subject (checked), a random id that
 *   carries no time, and `created_at` set to the day the collection opened, so it carries no
 *   submission time at all.
 * - `answer`: one row per answer (one per chosen option); same id and time rules as its response.
 *   Immutable, like `response`. A date, an exact number (decimal text), a Document id and a Person
 *   id are stored in `text_value`; yes/no and "not applicable" in `option_key`.
 * - `response_return`: an identified response handed back for a new revision, with the reason.
 *   Immutable. A response with a return row is no longer effective; its next revision is.
 * - `response_draft`: the saved, unsent answers of one admission (never in an anonymous
 *   collection), with a version the next save compares.
 *
 * Protocols (ADR 0171): an anonymous collection is a `survey` or a `rater_group`. A survey stores
 * no `response` or `answer` row: its answers go to `questionnaire_buffer` until close, when its one
 * Release (`questionnaire_release`) and its kept comments (`questionnaire_text`) are written and
 * the buffer is deleted. A rater group stores anonymous responses as before.
 * `questionnaire_minimum` keeps each family's dated Organization minimum. Collections that were
 * anonymous before survey Releases existed became `rater_group`: they keep their stored responses
 * and the aggregate reads they had.
 *
 * Answers on behalf (ADR 0009): a collection may declare the Host Permission under which staff
 * record an answer for its Respondent (`on_behalf_capability`, identified collections only). A
 * response recorded that way names the means (`paper`, `phone`, `in_person`), who recorded it and
 * an optional note; a response the Respondent sent has none of the three, and an anonymous or
 * confidential response never has them (checked).
 *
 * Revisions: a Respondent's responses to one collection about one subject are revisions 1, 2, …;
 * at most one is effective, the one without a return row.
 *
 * Classes: the classified columns carry every Data Class, because the class of a row is its
 * collection's (`answer_class` for answers, `participation_class` for who was admitted); the
 * engine's reads project them by that class. Discarding them (consent withdrawn) deletes every
 * revision through the audit kernel's disposal path.
 */
import { type AnyPgColumn, boolean, check, foreignKey, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import type { PermissionCode } from '@imans/app-kit';
import { sql } from 'drizzle-orm';
import { DATA_CLASSES, type DataClass, classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../db/schema/columns';
import type { SubjectKind } from '../ids';
import { type AnswerRow, type AnswerValue, ITEM_TYPES, type QuestionnaireDefinition } from './domain/definition';
import type { ReleasePlan } from './domain/plan';
import type { ReleaseDocument } from './domain/release';

export const IDENTITY_MODES = ['identified', 'confidential', 'anonymous'] as const;
export type IdentityMode = (typeof IDENTITY_MODES)[number];

/** How staff received an answer they record on behalf of its Respondent. */
export const ON_BEHALF_MEANS = ['paper', 'phone', 'in_person'] as const;
export type OnBehalfMeans = (typeof ON_BEHALF_MEANS)[number];

/**
 * The promise an anonymous collection is opened under (ADR 0171): `survey` (ADR 0130: a sealed
 * buffer read only as one Release) or `rater_group` (a small group of known raters, read only
 * pooled, after close). Every anonymous collection has one; no other has any.
 */
export const PROTOCOLS = ['survey', 'rater_group'] as const;
export type Protocol = (typeof PROTOCOLS)[number];

/** The families of the Organization minimum: one per protocol. */
export const MINIMUM_FAMILIES = PROTOCOLS;
export type MinimumFamily = Protocol;

/**
 * Who an admission is for: a Person, or an anonymous seat redeemed by a code (commands not built).
 */
export const PARTICIPATION_KINDS = ['person', 'seat'] as const;
export type ParticipationKind = (typeof PARTICIPATION_KINDS)[number];

export const RELEASE_OUTCOMES = ['released', 'insufficient'] as const;

export const COLLECTION_STATES = ['open', 'closed'] as const;
export type CollectionState = (typeof COLLECTION_STATES)[number];

/** `withdrawn`: taken back before it was answered, or its responses discarded. */
export const ADMISSION_STATES = ['admitted', 'answered', 'withdrawn'] as const;
export type AdmissionState = (typeof ADMISSION_STATES)[number];

/** A column by its SQL name in a check constraint, unqualified, as Postgres reads it back. */
const column = (name: string) => sql`${sql.identifier(name)}`;

type ThreeColumns = [AnyPgColumn, AnyPgColumn, AnyPgColumn];

/** Group values of a Respondent, by dimension (`{ unit: '…' }`): codes or ids, never names. */
export type GroupValues = Readonly<Record<string, string | null>>;

export const questionnaire = tenantTable('questionnaire', {
  /** `<module>.<name>`, unique per Organization. */
  key: text('key').notNull(),
}, table => [
  unique('questionnaire_key_unique').on(table.organizationId, table.key),
]);

export const questionnaireVersion = tenantTable('questionnaire_version', {
  questionnaireId: idColumn('questionnaire_id').notNull(),
  /** 1, 2, 3… per Questionnaire. */
  number: integer('number').notNull(),
  definition: jsonb('definition').$type<QuestionnaireDefinition>().notNull(),
}, (table, { reference }) => [
  reference(table.questionnaireId, questionnaire),
  unique('questionnaire_version_number_unique').on(table.organizationId, table.questionnaireId, table.number),
]);

export const questionnaireItem = tenantTable('questionnaire_item', {
  versionId: idColumn('version_id').notNull(),
  /** The item's stable id in the definition. */
  key: text('key').notNull(),
  type: enumColumn('type', ITEM_TYPES).notNull(),
  position: integer('position').notNull(),
  required: boolean('required').notNull(),
  hidden: boolean('hidden').notNull(),
}, (table, { reference }) => [
  reference(table.versionId, questionnaireVersion),
  unique('questionnaire_item_key_unique').on(table.organizationId, table.versionId, table.key),
]);

export const collection = tenantTable('collection', {
  versionId: idColumn('version_id').notNull(),
  identityMode: enumColumn('identity_mode', IDENTITY_MODES).notNull(),
  /** Applied to anonymous and confidential results; never below 3. */
  minGroupSize: integer('min_group_size').notNull(),
  /** The group dimensions Respondents are admitted with, in order. */
  dimensions: jsonb('dimensions').$type<readonly string[]>().notNull(),
  state: enumColumn('state', COLLECTION_STATES).notNull(),
  closedAt: instantColumn('closed_at'),
  /** The Data Class of every answer, return reason and draft of the collection. */
  answerClass: enumColumn('answer_class', DATA_CLASSES).$type<DataClass>().notNull(),
  /** The Data Class of who was admitted and who answered. */
  participationClass: enumColumn('participation_class', DATA_CLASSES).$type<DataClass>().notNull(),
  /** The Host Permission under which staff may record an answer on behalf of a Respondent; null: nobody may. Identified only. */
  onBehalfCapability: text('on_behalf_capability').$type<PermissionCode>(),
  /** The anonymous protocol; null exactly when the collection is not anonymous. */
  protocol: enumColumn('protocol', PROTOCOLS),
  /** The frozen Release Plan of a `survey`; null for every other collection. */
  releasePlan: jsonb('release_plan').$type<ReleasePlan>(),
  /** Mutable aggregate: commands compare it (ADR 0013). */
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.versionId, questionnaireVersion),
  unique('collection_identity_mode_unique').on(table.organizationId, table.id, table.identityMode),
  check('collection_min_group_size_check', sql`${column('min_group_size')} >= 3`),
  check('collection_on_behalf_check', sql`${column('on_behalf_capability')} is null or ${column('identity_mode')} = 'identified'`),
  check('collection_protocol_mode_check', sql`(${column('identity_mode')} = 'anonymous') = (${column('protocol')} is not null)`),
  check('collection_release_plan_check', sql`(${column('protocol')} is not null and ${column('protocol')} = 'survey') = (${column('release_plan')} is not null)`),
]);

export const participation = tenantTable('participation', {
  collectionId: idColumn('collection_id').notNull(),
  /** `seat`: an anonymous seat with no Person; no command creates one yet. */
  kind: enumColumn('kind', PARTICIPATION_KINDS).notNull().default('person'),
  /** Null exactly for a seat. */
  personId: classified(idColumn('person_id'), ...DATA_CLASSES),
  /** The hash of a seat's one-time code; null for a Person. */
  seatCodeHash: text('seat_code_hash'),
  /** The Host User who answers for the Person, when the admitting area knows it. */
  hostUserId: text('host_user_id'),
  state: enumColumn('state', ADMISSION_STATES).notNull(),
  /** Cleared when the answer is stored, so an answered admission keeps no copy of the response's group. */
  groupValues: classified(jsonb('group_values').$type<GroupValues>(), ...DATA_CLASSES),
  /** What the admission is about (a registered subject kind and its id), or both null. */
  aboutKind: text('about_kind').$type<SubjectKind>(),
  aboutId: idColumn('about_id'),
}, (table, { reference }) => [
  reference(table.collectionId, collection),
  uniqueIndex('participation_person_unique').on(table.organizationId, table.collectionId, table.personId).where(sql`${column('about_id')} is null`),
  uniqueIndex('participation_about_unique').on(table.organizationId, table.collectionId, table.personId, table.aboutKind, table.aboutId)
    .where(sql`${column('about_id')} is not null`),
  index('participation_user_idx').on(table.organizationId, table.hostUserId, table.state),
  check('participation_about_check', sql`(${column('about_kind')} is null) = (${column('about_id')} is null)`),
  check('participation_seat_check', sql`(${column('kind')} = 'person') = (${column('person_id')} is not null) and (${column('kind')} = 'seat') = (${column('seat_code_hash')} is not null)`),
]);

export const response = tenantTable('response', {
  collectionId: idColumn('collection_id').notNull(),
  /** Repeats the collection's mode, so the database ties the two together. */
  identityMode: enumColumn('identity_mode', IDENTITY_MODES).notNull(),
  versionId: idColumn('version_id').notNull(),
  /** Null exactly when the collection is anonymous. */
  respondentPersonId: classified(idColumn('respondent_person_id'), ...DATA_CLASSES),
  groupValues: classified(jsonb('group_values').$type<GroupValues>().notNull(), ...DATA_CLASSES),
  /** 1, then n+1 for each resubmission after a return; anonymous responses are always 1. */
  revision: integer('revision').notNull().default(1),
  /** Its admission's subject; always null in an anonymous collection. */
  aboutKind: text('about_kind').$type<SubjectKind>(),
  aboutId: idColumn('about_id'),
  /** How staff received the answer they recorded on the Respondent's behalf; null: the Respondent sent it. */
  onBehalfMeans: enumColumn('on_behalf_means', ON_BEHALF_MEANS),
  /** The Host User (or machine principal) who recorded it on behalf. */
  onBehalfRecordedBy: classified(text('on_behalf_recorded_by'), 'directory'),
  /** What the recorder noted about it, in the collection's answer class. */
  onBehalfNote: classified(text('on_behalf_note'), ...DATA_CLASSES),
}, (table, { reference }) => [
  foreignKey({
    name: 'response_collection_mode_fk',
    columns: [table.organizationId, table.collectionId, table.identityMode] as unknown as ThreeColumns,
    foreignColumns: [collection.organizationId, collection.id, collection.identityMode] as unknown as ThreeColumns,
  }),
  reference(table.versionId, questionnaireVersion),
  uniqueIndex('response_respondent_unique').on(table.organizationId, table.collectionId, table.respondentPersonId, table.revision)
    .where(sql`${column('about_id')} is null`),
  uniqueIndex('response_about_unique').on(table.organizationId, table.collectionId, table.respondentPersonId, table.aboutKind, table.aboutId, table.revision)
    .where(sql`${column('about_id')} is not null`),
  index('response_collection_idx').on(table.organizationId, table.collectionId),
  check('response_respondent_check', sql`(${column('identity_mode')} = 'anonymous') = (${column('respondent_person_id')} is null)`),
  check('response_about_check', sql`(${column('about_kind')} is null) = (${column('about_id')} is null) and (${column('identity_mode')} <> 'anonymous' or ${column('about_id')} is null)`),
  check('response_on_behalf_check', sql`(${column('on_behalf_means')} is null) = (${column('on_behalf_recorded_by')} is null) and (${column('on_behalf_means')} is not null or ${column('on_behalf_note')} is null) and (${column('identity_mode')} = 'identified' or ${column('on_behalf_means')} is null)`),
]);

export const answer = tenantTable('answer', {
  responseId: idColumn('response_id').notNull(),
  itemId: idColumn('item_id').notNull(),
  numberValue: classified(integer('number_value'), ...DATA_CLASSES),
  optionKey: classified(text('option_key'), ...DATA_CLASSES),
  textValue: classified(text('text_value'), ...DATA_CLASSES),
}, (table, { reference }) => [
  reference(table.responseId, response),
  reference(table.itemId, questionnaireItem),
  index('answer_response_idx').on(table.organizationId, table.responseId),
  check('answer_one_value_check', sql`num_nonnulls(${column('number_value')}, ${column('option_key')}, ${column('text_value')}) = 1`),
]);

/** A response handed back to its Respondent for a new revision. Insert-only, immutable. */
export const responseReturn = tenantTable('response_return', {
  responseId: idColumn('response_id').notNull(),
  /** Why it was returned, shown to the Respondent. */
  reason: classified(text('reason').notNull(), ...DATA_CLASSES),
}, (table, { reference }) => [
  reference(table.responseId, response),
  unique('response_return_response_unique').on(table.organizationId, table.responseId),
]);

/**
 * The saved, unsent answers of one admission of an identified or confidential collection: one per
 * admission, replaced under its version, deleted on submission or after 30 idle days. Anonymous
 * drafts are never stored here; they stay on the device.
 */
export const responseDraft = tenantTable('response_draft', {
  participationId: idColumn('participation_id').notNull(),
  answers: classified(jsonb('answers').$type<Readonly<Record<string, AnswerValue>>>().notNull(), ...DATA_CLASSES),
  savedAt: instantColumn('saved_at').notNull(),
  /** Mutable aggregate: the Respondent's next save names it (ADR 0013). */
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.participationId, participation),
  unique('response_draft_participation_unique').on(table.organizationId, table.participationId),
]);

/**
 * The Organization minimum of each family (ADR 0171): dated rows, insert-only
 * (immutable). The latest row in effect when a collection opens is its family's minimum; without
 * one, the code default (5 for surveys, 3 for rater groups) applies.
 */
export const questionnaireMinimum = tenantTable('questionnaire_minimum', {
  family: enumColumn('family', MINIMUM_FAMILIES).notNull(),
  minGroupSize: integer('min_group_size').notNull(),
  effectiveFrom: instantColumn('effective_from').notNull(),
  reason: text('reason').notNull(),
  /** The Host User (or machine principal) who set it. */
  setBy: text('set_by').notNull(),
}, table => [
  index('questionnaire_minimum_family_idx').on(table.organizationId, table.family, table.effectiveFrom),
  check('questionnaire_minimum_size_check', sql`${column('min_group_size')} >= 3`),
]);

/**
 * The sealed buffer of an open `survey` collection (ADR 0130): one row per answer
 * set, with a random id, the coarsened group values and the answer rows, and no Person, Host User,
 * admission or submission time (`created_at` is the day the collection opened, the same for every
 * row). Deleted when the collection closes and its Release is computed.
 */
export const questionnaireBuffer = tenantTable('questionnaire_buffer', {
  collectionId: idColumn('collection_id').notNull(),
  groupValues: classified(jsonb('group_values').$type<GroupValues>().notNull(), ...DATA_CLASSES),
  answers: classified(jsonb('answers').$type<readonly AnswerRow[]>().notNull(), ...DATA_CLASSES),
}, (table, { reference }) => [
  reference(table.collectionId, collection),
  index('questionnaire_buffer_collection_idx').on(table.organizationId, table.collectionId),
]);

/**
 * The one Release of a closed `survey` collection (ADR 0130): its outcome, the algorithm
 * and a digest of its input, and the released document. Immutable: a later fix of the engine never
 * changes a past Release.
 */
export const questionnaireRelease = tenantTable('questionnaire_release', {
  collectionId: idColumn('collection_id').notNull(),
  outcome: enumColumn('outcome', RELEASE_OUTCOMES).notNull(),
  algorithm: text('algorithm').notNull(),
  /** SHA-256 of the canonical input: the plan, the minimum, the admitted count and the sealed rows without their ids. */
  digest: text('digest').notNull(),
  document: jsonb('document').$type<ReleaseDocument>().notNull(),
}, (table, { reference }) => [
  reference(table.collectionId, collection),
  unique('questionnaire_release_collection_unique').on(table.organizationId, table.collectionId),
]);

/**
 * The comments of a released survey: one row per text, written at close in
 * shuffled order with a random id and no key to any response or other comment. Kept only for an
 * item with the plan's comment minimum of non-empty texts. Immutable.
 */
export const questionnaireText = tenantTable('questionnaire_text', {
  collectionId: idColumn('collection_id').notNull(),
  /** The text item's stable id in the definition. */
  item: text('item').notNull(),
  text: classified(text('text').notNull(), ...DATA_CLASSES),
}, (table, { reference }) => [
  reference(table.collectionId, collection),
  index('questionnaire_text_item_idx').on(table.organizationId, table.collectionId, table.item),
]);
