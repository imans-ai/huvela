/**
 * Tables of operation group `structure` of the `org` area, in the `huvela` schema (ADR 0013, ADR
 * 0016), prefixed `org_`. Re-exported by the area's `schema.ts`. Only this group reads or writes
 * them; other modules ask the area's entry point.
 *
 * - `org_unit`: an Organisational Unit, open from `opened_on` and closed from `closed_on`. What
 *   changes over time (name, parent, type, default Cost Centre, Legal Entity restriction) is the
 *   Timeline `org_unit_version`.
 * - `org_cost_centre`: a Cost Centre, its code unique per Organization, active from `active_from`
 *   until the day before `active_until`.
 * - `org_job`: a Job of the catalogue, its code unique per Organization; title, description,
 *   whether it is usable as a Function, its Job Family and Job Level (ADR 0060), the structured job
 *   description, its pack attributes and whether it is visible internally are the Timeline
 *   `org_job_version`.
 * - `org_job_family`: a Job Family, or a family group when another family names it as parent (two
 *   tiers at most), active from `active_from` until the day before `active_until`.
 * - `org_job_level`: a Job Level of one Career Track, its rank unique inside the track, with an
 *   optional comparable rank across tracks that is display only.
 * - `org_setting`: one row per Organization: the default reporting mode of new relationships, the
 *   position-management switch and the organisation-design revision.
 *
 * No column refers to a person (ADR 0016). Legal Entities belong to the `structure` kernel module,
 * so their references are checked through its entry point, not by a foreign key.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { timelineTable } from '../../../kernel/timeline';

/** How a new relationship's manager is found by default (ADR 0016 item 2). */
export const REPORTING_MODES = ['unit_head', 'explicit'] as const;
export type ReportingMode = (typeof REPORTING_MODES)[number];

/**
 * The Career Tracks (ADR 0060 item 2): a closed list, never extended by an Organization, because
 * representation metrics and default cohorts read `management` and `executive` as "leadership".
 */
export const CAREER_TRACKS = ['individual_contributor', 'management', 'executive'] as const;
export type CareerTrack = (typeof CAREER_TRACKS)[number];

/** Whether a structured requirement must be met or is only preferred. */
export const REQUIREMENT_STRENGTHS = ['required', 'preferred'] as const;
export type RequirementStrength = (typeof REQUIREMENT_STRENGTHS)[number];

/** One structured requirement line of a job description: a certification, a licence or a language. */
export interface RequirementLine {
  readonly name: string;
  /** A language's level (free text such as "B2" or "fluent"); `null` for other lines. */
  readonly level: string | null;
  readonly strength: RequirementStrength;
}

/** The structured requirements of a job description; every part optional. */
export interface JobRequirements {
  /** A code of the Catalog `org.education_level`, and whether it is required or preferred. */
  readonly education: { readonly code: string; readonly strength: RequirementStrength } | null;
  readonly experienceMonths: { readonly months: number; readonly strength: RequirementStrength } | null;
  readonly certifications: readonly RequirementLine[];
  readonly licences: readonly RequirementLine[];
  readonly languages: readonly RequirementLine[];
}

export const EMPTY_REQUIREMENTS: JobRequirements = Object.freeze({
  education: null,
  experienceMonths: null,
  certifications: [],
  licences: [],
  languages: [],
});

/** A Job's pack attributes: one object per Country Pack code, which only that pack reads and validates. */
export type PackAttributes = Readonly<Record<string, Readonly<Record<string, unknown>>>>;
/** The attribute schema version each pack's part was validated against. */
export type PackSchemaVersions = Readonly<Record<string, string>>;

export const orgUnit = tenantTable('org_unit', {
  openedOn: localDateColumn('opened_on').notNull(),
  /** First day the unit no longer exists; null while it does. */
  closedOn: localDateColumn('closed_on'),
  version: integer('version').notNull().default(1),
}, () => [
  check('org_unit_dates_check', sql`"closed_on" is null or "closed_on" > "opened_on"`),
]);

export const orgCostCentre = tenantTable('org_cost_centre', {
  code: text('code').notNull(),
  name: text('name').notNull(),
  parentId: idColumn('parent_id'),
  /** Usable only by relationships of this Legal Entity; null: by any. */
  legalEntityId: idColumn('legal_entity_id'),
  activeFrom: localDateColumn('active_from').notNull(),
  /** First day the centre is no longer active; null while it is. */
  activeUntil: localDateColumn('active_until'),
  version: integer('version').notNull().default(1),
}, table => [
  // A reference to the same table, composite with the Organization like every `reference()`.
  foreignKey({
    name: 'org_cost_centre_parent_id_fk',
    columns: [table.organizationId, table.parentId],
    foreignColumns: [table.organizationId, table.id],
  }),
  unique('org_cost_centre_code_unique').on(table.organizationId, table.code),
  check('org_cost_centre_dates_check', sql`"active_until" is null or "active_until" > "active_from"`),
]);

/** The attributes of a unit that change over time (ADR 0006). */
export const orgUnitVersion = timelineTable('org_unit_version', {
  name: text('name').notNull(),
  parentId: idColumn('parent_id'),
  /** A code of the Catalog `org.unit_type`. */
  typeCode: text('type_code').notNull(),
  defaultCostCentreId: idColumn('default_cost_centre_id'),
  /** The unit and its subtree belong to this Legal Entity only; null: to any. */
  legalEntityId: idColumn('legal_entity_id'),
}, (table, { reference }) => [
  reference(table.subjectId, orgUnit),
  reference(table.parentId, orgUnit, { name: 'org_unit_version_parent_id_fk' }),
  reference(table.defaultCostCentreId, orgCostCentre),
  index('org_unit_version_parent_idx').on(table.organizationId, table.parentId),
]);

export const orgJobFamily = tenantTable('org_job_family', {
  code: text('code').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  /** The family group this family belongs to; a family that has children has no parent (two tiers). */
  parentId: idColumn('parent_id'),
  activeFrom: localDateColumn('active_from').notNull(),
  /** First day the family is no longer offered; null while it is. */
  activeUntil: localDateColumn('active_until'),
  version: integer('version').notNull().default(1),
}, table => [
  foreignKey({
    name: 'org_job_family_parent_id_fk',
    columns: [table.organizationId, table.parentId],
    foreignColumns: [table.organizationId, table.id],
  }),
  unique('org_job_family_code_unique').on(table.organizationId, table.code),
  check('org_job_family_dates_check', sql`"active_until" is null or "active_until" > "active_from"`),
  check('org_job_family_parent_check', sql`"parent_id" is null or "parent_id" <> "id"`),
]);

export const orgJobLevel = tenantTable('org_job_level', {
  code: text('code').notNull(),
  name: text('name').notNull(),
  track: enumColumn('track', CAREER_TRACKS).notNull(),
  /** The order inside the track, from 1; unique per track. */
  rankInTrack: integer('rank_in_track').notNull(),
  /** Puts tracks side by side on a screen; never establishes equal work or equal pay. */
  comparableRank: integer('comparable_rank'),
  /** What the level expects: scope, autonomy and impact. */
  scopeText: text('scope_text'),
  activeFrom: localDateColumn('active_from').notNull(),
  activeUntil: localDateColumn('active_until'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('org_job_level_code_unique').on(table.organizationId, table.code),
  unique('org_job_level_rank_unique').on(table.organizationId, table.track, table.rankInTrack),
  check('org_job_level_rank_check', sql`"rank_in_track" > 0 and ("comparable_rank" is null or "comparable_rank" > 0)`),
  check('org_job_level_dates_check', sql`"active_until" is null or "active_until" > "active_from"`),
]);

export const orgJob = tenantTable('org_job', {
  code: text('code').notNull(),
  /** Usable only by relationships of this Legal Entity; null: by any. */
  legalEntityId: idColumn('legal_entity_id'),
  /** First day the Job is no longer offered; null while it is. */
  deactivatedOn: localDateColumn('deactivated_on'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('org_job_code_unique').on(table.organizationId, table.code),
]);

/** The attributes of a Job that change over time (ADR 0006). */
export const orgJobVersion = timelineTable('org_job_version', {
  title: text('title').notNull(),
  description: text('description'),
  usableAsFunction: boolean('usable_as_function').notNull().default(false),
  /** The Job Family and Job Level of the Job (ADR 0060): at most one each, both optional. */
  familyId: idColumn('family_id'),
  levelId: idColumn('level_id'),
  /** The structured job description, every part optional. */
  summary: text('summary'),
  responsibilities: jsonb('responsibilities').$type<readonly string[]>().notNull().default([]),
  requirements: jsonb('requirements').$type<JobRequirements>(),
  workingConditions: text('working_conditions'),
  packData: jsonb('pack_data').$type<PackAttributes>().notNull().default({}),
  packSchema: jsonb('pack_schema').$type<PackSchemaVersions>().notNull().default({}),
  /**
   * Whether the Organization shows the Job to its people (O2): career's catalogue and possibilities
   * leave a hidden Job out, never redacted. Visible by default.
   */
  internallyVisible: boolean('internally_visible').notNull().default(true),
}, (table, { reference }) => [
  reference(table.subjectId, orgJob),
  reference(table.familyId, orgJobFamily),
  reference(table.levelId, orgJobLevel),
  index('org_job_version_family_idx').on(table.organizationId, table.familyId),
  index('org_job_version_level_idx').on(table.organizationId, table.levelId),
]);

export const orgSetting = tenantTable('org_setting', {
  defaultReportingMode: enumColumn('default_reporting_mode', REPORTING_MODES).notNull().default('unit_head'),
  positionManagement: boolean('position_management').notNull().default(false),
  /** Raised by every edit of the organisation design; edits take this row's lock first. */
  designRevision: integer('design_revision').notNull().default(0),
  version: integer('version').notNull().default(1),
}, table => [
  unique('org_setting_organization_unique').on(table.organizationId),
]);
