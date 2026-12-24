/**
 * Tables of operation group `surveys` of the `climate` area, in the
 * `huvela` schema (ADR 0013), prefixed `climate_`. Re-exported by the area's `schema.ts`.
 *
 * - `climate_bank_item`: an item the Organization added to the Question Bank, under a stable key
 *   `bank.<theme>.<n>`. A text correction raises `revision` and keeps the key; a change of meaning,
 *   type, polarity or options is a new key. The shipped items live in code (`bank-shipped.ts`).
 * - `climate_survey`: a Survey, `draft → published → archived`, with its working copy (title,
 *   purpose, locales and elements); editing a published Survey changes the working copy until the
 *   next revision is published.
 * - `climate_survey_revision`: an immutable published revision: its content, the questionnaire
 *   definition and engine version published from it, and its estimated minutes. A Round pins one.
 *
 * The questionnaire kernel's versions belong to it: their ids carry no foreign key.
 */
import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { BANK_ITEM_TYPES, type ChoiceOption, type EngineDefinition, POLARITIES, SURVEY_KINDS, type SurveyContent } from './domain/content';

export const SURVEY_STATES = ['draft', 'published', 'archived'] as const;
export type SurveyState = (typeof SURVEY_STATES)[number];

type Localized = Readonly<Record<string, string>>;

export const climateBankItem = tenantTable('climate_bank_item', {
  key: text('key').notNull(),
  theme: text('theme').notNull(),
  /** The name of a Theme of the Organization's own; empty for a shipped Theme. */
  themeName: jsonb('theme_name').$type<Localized>().notNull().default({}),
  type: enumColumn('type', BANK_ITEM_TYPES).notNull(),
  polarity: enumColumn('polarity', POLARITIES).notNull().default('positive'),
  text: jsonb('text').$type<Localized>().notNull(),
  options: jsonb('options').$type<readonly ChoiceOption[]>().notNull().default([]),
  revision: integer('revision').notNull().default(1),
  active: boolean('active').notNull().default(true),
  savedAt: instantColumn('saved_at').notNull(),
  savedBy: classified(text('saved_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('climate_bank_item_key_unique').on(table.organizationId, table.key),
]);

export const climateSurvey = tenantTable('climate_survey', {
  kind: enumColumn('kind', SURVEY_KINDS).notNull(),
  state: enumColumn('state', SURVEY_STATES).notNull().default('draft'),
  /** The working copy: what the next revision publishes. */
  content: jsonb('content').$type<SurveyContent>().notNull(),
  /** The template it started from, if any. */
  template: text('template'),
  /** The number of the latest published revision; `null` until the first. */
  publishedRevision: integer('published_revision'),
  /** The working copy differs from the latest published revision. */
  changed: boolean('changed').notNull().default(true),
  savedAt: instantColumn('saved_at').notNull(),
  savedBy: classified(text('saved_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
});

export const climateSurveyRevision = tenantTable('climate_survey_revision', {
  surveyId: idColumn('survey_id').notNull(),
  number: integer('number').notNull(),
  content: jsonb('content').$type<SurveyContent>().notNull(),
  /** The definition published to the questionnaire kernel, with the earlier items kept hidden. */
  questionnaire: jsonb('questionnaire').$type<EngineDefinition>().notNull(),
  questionnaireVersionId: idColumn('questionnaire_version_id').notNull(),
  minutes: integer('minutes').notNull(),
  publishedAt: instantColumn('published_at').notNull(),
  publishedBy: classified(text('published_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.surveyId, climateSurvey),
  unique('climate_survey_revision_number_unique').on(table.organizationId, table.surveyId, table.number),
]);
