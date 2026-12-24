/**
 * Tables of the `competencies` area (ADR 0103), in the `huvela` schema
 * (ADR 0013), each with the area's prefix `competencies_`. Re-exported by
 * `server/db/schema/index.ts`. Only this area reads or writes them; other modules ask its entry
 * point.
 *
 * - `competencies_competency`: one Competency of the library, its code unique per Organization,
 *   `active` or `retired`. What it says is in its versions.
 * - `competencies_competency_version`: an immutable version: names and descriptions per locale, the
 *   optional kind (`knowledge | skill | attitude`, CHA in pt-br), the group (a code of the Catalog
 *   `competencies.group`), the Proficiency Scale version it is rated on, ordered Behaviours,
 *   optional per-level anchors that override the scale's and, for group `values`, the Company Value
 *   it cites (the code and the label shown when it was cited, nothing else).
 * - `competencies_scale_version`: an immutable version of a Proficiency Scale family: two to seven
 *   named levels with a generic behavioural anchor each, and whether the publisher declared it
 *   comparable with the previous version of the family.
 * - `competencies_profile` and the Timeline `competencies_profile_version`: one profile per scope
 *   (`organization`, `leadership`, `job_family`, `job_level`, `family_level`, `job`); each Timeline
 *   row holds the expected level of every competency of that scope from a date.
 * - `competencies_assessment`: a dated assessed level of one Employment Relationship, with its
 *   source (a released review result, or a direct assessment with its author, note and the
 *   person's optional response); append-only except for the supersession and withdrawal marks and
 *   the response. The level, date, source, note, author and response are Data Class `performance`.
 *
 * People, relationships, Legal Entities, Jobs, Job Families and Job Levels belong to other modules:
 * their ids carry no foreign key and are checked by the commands through those modules' entry
 * points.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../db/schema/columns';
import { timelineTable } from '../../kernel/timeline';

/** CHA (pt-br) / KSA (en): what a competency is mostly made of; optional. */
export const COMPETENCY_KINDS = ['knowledge', 'skill', 'attitude'] as const;
export type CompetencyKind = (typeof COMPETENCY_KINDS)[number];

export const COMPETENCY_STATES = ['active', 'retired'] as const;
export type CompetencyState = (typeof COMPETENCY_STATES)[number];

/**
 * The scopes a profile row is set for, from the least to the most specific. A unit scope is not
 * offered: a unit and a level are not comparable.
 */
export const SCOPE_KINDS = ['organization', 'leadership', 'job_family', 'job_level', 'family_level', 'job'] as const;
export type ScopeKind = (typeof SCOPE_KINDS)[number];

/**
 * Where an assessed level came from: a released review result (ADR 0103), or a direct assessment by
 * the line manager or a holder of `huvela.competencies.assess`, with a required note, for
 * `knowledge` and `skill` competencies only (ADR 0120; `observations` group).
 */
export const ASSESSMENT_SOURCES = ['review_result', 'direct'] as const;
export type AssessmentSourceKind = (typeof ASSESSMENT_SOURCES)[number];

/** A text per locale (`pt-br`, `pt-pt`, `en`, `es`); free text is never translated. */
export type LocalizedText = Readonly<Record<string, string>>;

export interface StoredBehaviour {
  /** Stable inside the competency, kept across versions so a review can point at it. */
  readonly id: string;
  readonly text: LocalizedText;
}

export interface StoredScaleLevel {
  /** 1 to n, n the number of levels. */
  readonly level: number;
  readonly name: LocalizedText;
  readonly anchor: LocalizedText;
}

/** One competency's expected level inside a profile row set. */
export interface StoredExpectation {
  readonly competencyId: string;
  readonly expectedLevel: number;
}

/** The Company Value a competency of group `values` cites: its code and the label shown when it was cited. */
export interface StoredCompanyValue {
  readonly code: string;
  readonly labels: LocalizedText;
  readonly labelKey: string | null;
}

export const competenciesCompetency = tenantTable('competencies_competency', {
  code: text('code').notNull(),
  state: enumColumn('state', COMPETENCY_STATES).notNull().default('active'),
  retiredAt: instantColumn('retired_at'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('competencies_competency_code_unique').on(table.organizationId, table.code),
]);

export const competenciesScaleVersion = tenantTable('competencies_scale_version', {
  /** The scale's lineage, a code chosen by the publisher (`proficiency-5`). */
  family: text('family').notNull(),
  number: integer('number').notNull(),
  name: jsonb('name').$type<LocalizedText>().notNull(),
  levels: jsonb('levels').$type<readonly StoredScaleLevel[]>().notNull(),
  comparableWithPrevious: boolean('comparable_with_previous').notNull().default(false),
  publishedAt: instantColumn('published_at').notNull(),
  publishedBy: classified(text('published_by').notNull(), 'directory'),
}, table => [
  unique('competencies_scale_version_number_unique').on(table.organizationId, table.family, table.number),
  check('competencies_scale_version_number_check', sql`"number" >= 1`),
]);

export const competenciesCompetencyVersion = tenantTable('competencies_competency_version', {
  competencyId: idColumn('competency_id').notNull(),
  number: integer('number').notNull(),
  name: jsonb('name').$type<LocalizedText>().notNull(),
  description: jsonb('description').$type<LocalizedText>().notNull().default({}),
  kind: enumColumn('kind', COMPETENCY_KINDS),
  /** A code of the Catalog `competencies.group`. */
  groupCode: text('group_code').notNull(),
  scaleVersionId: idColumn('scale_version_id').notNull(),
  behaviours: jsonb('behaviours').$type<readonly StoredBehaviour[]>().notNull().default([]),
  /** Anchors per level (`"3"`) that replace the scale's generic ones for this competency. */
  anchors: jsonb('anchors').$type<Readonly<Record<string, LocalizedText>>>().notNull().default({}),
  /** The Company Value cited, only in group `values`. */
  companyValue: jsonb('company_value').$type<StoredCompanyValue>(),
  publishedAt: instantColumn('published_at').notNull(),
  publishedBy: classified(text('published_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.competencyId, competenciesCompetency),
  reference(table.scaleVersionId, competenciesScaleVersion),
  unique('competencies_competency_version_number_unique').on(table.organizationId, table.competencyId, table.number),
]);

export const competenciesProfile = tenantTable('competencies_profile', {
  scopeKind: enumColumn('scope_kind', SCOPE_KINDS).notNull(),
  /** The Job, Job Level or Job Family; the family for `family_level`; null for the other kinds. */
  refId: idColumn('ref_id'),
  /** The Job Level of a `family_level` scope. */
  secondRefId: idColumn('second_ref_id'),
  /** `<kind>:<ref>:<second ref>`, so that one profile exists per scope. */
  scopeKey: text('scope_key').notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  unique('competencies_profile_scope_unique').on(table.organizationId, table.scopeKey),
]);

/** The expected levels of one scope over time (ADR 0006): the whole row set holds from a date. */
export const competenciesProfileVersion = timelineTable('competencies_profile_version', {
  rows: jsonb('rows').$type<readonly StoredExpectation[]>().notNull().default([]),
}, (table, { reference }) => [reference(table.subjectId, competenciesProfile)]);

export const competenciesAssessment = tenantTable('competencies_assessment', {
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  competencyId: idColumn('competency_id').notNull(),
  competencyVersionId: idColumn('competency_version_id').notNull(),
  scaleVersionId: idColumn('scale_version_id').notNull(),
  level: classified(integer('level').notNull(), 'performance'),
  assessedOn: classified(localDateColumn('assessed_on').notNull(), 'performance'),
  sourceKind: classified(enumColumn('source_kind', ASSESSMENT_SOURCES).notNull(), 'performance'),
  sourceId: classified(idColumn('source_id').notNull(), 'performance'),
  sourceVersion: classified(integer('source_version').notNull(), 'performance'),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  /** A direct assessment's note (required for that source) and the Person who wrote it. */
  note: classified(text('note'), 'performance'),
  authorPersonId: classified(idColumn('author_person_id'), 'performance'),
  /** The assessed person's response to a direct assessment, once. */
  response: classified(text('response'), 'performance'),
  respondedAt: classified(instantColumn('responded_at'), 'performance'),
  /** Set when a newer version of the same source replaced the row; `superseded_by` is the row that did, if any. */
  supersededAt: instantColumn('superseded_at'),
  supersededBy: idColumn('superseded_by'),
  withdrawnAt: instantColumn('withdrawn_at'),
}, (table, { reference }) => [
  reference(table.competencyId, competenciesCompetency),
  reference(table.competencyVersionId, competenciesCompetencyVersion),
  reference(table.scaleVersionId, competenciesScaleVersion),
  index('competencies_assessment_relationship_idx').on(table.organizationId, table.relationshipId, table.competencyId),
  index('competencies_assessment_person_idx').on(table.organizationId, table.personId),
  index('competencies_assessment_source_idx').on(table.organizationId, table.sourceKind, table.sourceId),
  check('competencies_assessment_level_check', sql`"level" >= 1`),
]);

export * from './observations/schema';
