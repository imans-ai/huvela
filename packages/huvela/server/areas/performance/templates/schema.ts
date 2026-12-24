/**
 * Tables of operation group `templates` of the `performance` area (ADR 0100, ADR 0102), in the
 * `huvela` schema (ADR 0013), prefixed `performance_`. Re-exported by the area's `schema.ts`.
 *
 * - `performance_rating_scale`: an immutable Rating Scale version of a family (labels with their
 *   ranks and cut-offs).
 * - `performance_template`: a Review Template, its draft definition and the version in force.
 * - `performance_template_version`: an immutable published version: name and definition, pinned by
 *   a cycle at launch.
 * - `performance_review_programme`: a Review Programme.
 *
 * Templates name no Person; the publishers' Host User ids are `directory`.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import type { LocalizedText } from './common';
import type { TemplateDefinition } from './domain/definition';
import { PROGRAMME_STATES, type ProgrammeEligibility, type StageOffsets } from './domain/programme';
import type { RatingLabel } from './domain/scale';

export const TEMPLATE_STATES = ['draft', 'published', 'retired'] as const;
export type TemplateState = (typeof TEMPLATE_STATES)[number];

/** A template's draft: what the next published version will be. */
export interface TemplateDraft {
  readonly name: LocalizedText;
  readonly description: LocalizedText | null;
  /** May be incomplete; checked in full at publication. */
  readonly definition: TemplateDefinition;
}

export const performanceRatingScale = tenantTable('performance_rating_scale', {
  /** The scale's lineage, a code chosen by the publisher (`performance-5`). */
  family: text('family').notNull(),
  number: integer('number').notNull(),
  name: jsonb('name').$type<LocalizedText>().notNull(),
  labels: jsonb('labels').$type<readonly RatingLabel[]>().notNull(),
  comparableWithPrevious: boolean('comparable_with_previous').notNull().default(false),
  publishedAt: instantColumn('published_at').notNull(),
  publishedBy: classified(text('published_by').notNull(), 'directory'),
}, table => [
  unique('performance_rating_scale_number_unique').on(table.organizationId, table.family, table.number),
  check('performance_rating_scale_number_check', sql`"number" >= 1`),
]);

export const performanceTemplate = tenantTable('performance_template', {
  code: text('code').notNull(),
  state: enumColumn('state', TEMPLATE_STATES).notNull().default('draft'),
  draft: jsonb('draft').$type<TemplateDraft>().notNull(),
  /** The latest published version; none before the first publication. */
  currentVersionId: idColumn('current_version_id'),
  updatedAt: instantColumn('updated_at').notNull(),
  updatedBy: classified(text('updated_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('performance_template_code_unique').on(table.organizationId, table.code),
]);

/**
 * A Review Programme: the template it enrols into (its version in force is pinned by each review at
 * enrolment), the anchor and its parameters, the stage offsets, the eligibility rule and its state.
 * `preset` names the pack preset it was made from; its offsets and anchor then stay the preset's.
 */
export const performanceReviewProgramme = tenantTable('performance_review_programme', {
  name: text('name').notNull(),
  templateId: idColumn('template_id').notNull(),
  anchor: text('anchor').notNull(),
  anchorParameters: jsonb('anchor_parameters').$type<Readonly<Record<string, unknown>>>().notNull().default({}),
  offsets: jsonb('offsets').$type<StageOffsets>().notNull(),
  eligibility: jsonb('eligibility').$type<ProgrammeEligibility>().notNull(),
  preset: text('preset'),
  state: enumColumn('state', PROGRAMME_STATES).notNull().default('draft'),
  updatedAt: instantColumn('updated_at').notNull(),
  updatedBy: classified(text('updated_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.templateId, performanceTemplate),
]);

export const performanceTemplateVersion = tenantTable('performance_template_version', {
  templateId: idColumn('template_id').notNull(),
  number: integer('number').notNull(),
  name: jsonb('name').$type<LocalizedText>().notNull(),
  description: jsonb('description').$type<LocalizedText>(),
  definition: jsonb('definition').$type<TemplateDefinition>().notNull(),
  ratingScaleId: idColumn('rating_scale_id'),
  publishedAt: instantColumn('published_at').notNull(),
  publishedBy: classified(text('published_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.templateId, performanceTemplate),
  reference(table.ratingScaleId, performanceRatingScale),
  unique('performance_template_version_number_unique').on(table.organizationId, table.templateId, table.number),
  check('performance_template_version_number_check', sql`"number" >= 1`),
]);
