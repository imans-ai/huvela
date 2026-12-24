/**
 * Tables of operation group `rounds` of the `climate` area, in the
 * `huvela` schema (ADR 0013), prefixed `climate_`. Re-exported by the area's `schema.ts`.
 *
 * - `climate_series`: a pulse Series, a recurring Survey with a cadence, `active | paused`. Journey
 *   and open-channel Series are not among them.
 * - `climate_round`: a Survey Round, `scheduled → open → closed → released | insufficient`, or
 *   `cancelled` before it opens: the pinned revision and engine version, the identity mode (locked
 *   when scheduled), the Audience version, the Group Dimensions and the unit level, the instants
 *   and the share date, and, once open, the questionnaire Collection, the minimum, the Release Plan
 *   as sent and the coverage counts.
 * - `climate_round_audience`: the cohort frozen at opening, one row per Person in scope: the
 *   relationship chosen for their group values, the channel (`user` or `none`, and why), and the
 *   Admission when they were admitted. For opted-in Rounds only, the Reporting Group assigned at
 *   opening is kept for the respondent's shared summary. It never identifies a response.
 * - `climate_reporting_group`: a Round's Reporting Groups, decided from admitted counts at opening:
 *   the `unit_top` unit, the child units merged (`direct` for those assigned to the `unit_top` unit
 *   itself), whether it is a residual, and the admitted count.
 *
 * People, relationships, units, Audiences and the questionnaire's Collections and versions belong to
 * other modules: their ids carry no foreign key.
 */
import { sql } from 'drizzle-orm';
import { boolean, foreignKey, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { climateSurvey } from '../surveys/schema';

export const SERIES_STATES = ['active', 'paused'] as const;
export type SeriesState = (typeof SERIES_STATES)[number];

export const ROUND_STATES = ['scheduled', 'open', 'closed', 'released', 'insufficient', 'cancelled'] as const;
export type RoundState = (typeof ROUND_STATES)[number];

export const ROUND_IDENTITY_MODES = ['anonymous', 'identified'] as const;
export type RoundIdentityMode = (typeof ROUND_IDENTITY_MODES)[number];

export const CHANNELS = ['user', 'none'] as const;
export type Channel = (typeof CHANNELS)[number];

/** Why someone in scope was not invited: no Host User, or the fatigue rule. */
export const UNREACHABLE_REASONS = ['no_user', 'fatigue'] as const;
export type UnreachableReason = (typeof UNREACHABLE_REASONS)[number];

/** The Release Plan a Round sent to the engine, as stored with it. */
export type StoredPlan = Readonly<Record<string, unknown>>;

export const climateSeries = tenantTable('climate_series', {
  surveyId: idColumn('survey_id').notNull(),
  kind: enumColumn('kind', ['pulse', 'journey', 'open_channel'] as const).notNull().default('pulse'),
  hrContact: classified(text('hr_contact'), 'directory'),
  ethicsAddress: classified(text('ethics_address'), 'directory'),
  /** Days between two Rounds of the Series; at least 14. */
  cadenceDays: integer('cadence_days'),
  state: enumColumn('state', SERIES_STATES).notNull().default('active'),
  savedAt: instantColumn('saved_at').notNull(),
  savedBy: classified(text('saved_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.surveyId, climateSurvey),
  uniqueIndex('climate_series_suggestion_box_idx').on(table.organizationId).where(sql`${table.kind} = 'open_channel'`),
]);

export const climateRound = tenantTable('climate_round', {
  surveyId: idColumn('survey_id').notNull(),
  surveyRevision: integer('survey_revision').notNull(),
  questionnaireVersionId: idColumn('questionnaire_version_id').notNull(),
  seriesId: idColumn('series_id'),
  suggestionMonth: localDateColumn('suggestion_month'),
  comparisonRoundId: idColumn('comparison_round_id'),
  shareReportingGroup: boolean('share_reporting_group').notNull().default(false),
  identityMode: enumColumn('identity_mode', ROUND_IDENTITY_MODES).notNull(),
  /** The `audience` kernel's Audience and the version the Round stores. */
  audienceId: idColumn('audience_id').notNull(),
  audienceVersionId: idColumn('audience_version_id').notNull(),
  dimensions: jsonb('dimensions').$type<readonly string[]>().notNull().default([]),
  /** The depth of `unit_top` below the root unit (0 is the root). */
  unitLevel: integer('unit_level').notNull().default(1),
  opensAt: instantColumn('opens_at').notNull(),
  closesAt: instantColumn('closes_at').notNull(),
  /** The date results are promised to be shared by, in the invitation. */
  shareOn: localDateColumn('share_on').notNull(),
  state: enumColumn('state', ROUND_STATES).notNull().default('scheduled'),
  collectionId: idColumn('collection_id'),
  /** The Collection's minimum group size, once open. */
  minimum: integer('minimum'),
  releasePlan: jsonb('release_plan').$type<StoredPlan & { readonly groupCoverage?: Readonly<Record<string, number | null>> }>(),
  inScope: integer('in_scope'),
  reachable: integer('reachable'),
  /** The breakdowns were dropped at opening: fewer than twice the minimum could be invited. */
  totalOnly: boolean('total_only').notNull().default(false),
  scheduledBy: classified(text('scheduled_by').notNull(), 'directory'),
  openedAt: instantColumn('opened_at'),
  openedBy: classified(text('opened_by'), 'directory'),
  openedByPersonId: classified(idColumn('opened_by_person_id'), 'directory'),
  closedAt: instantColumn('closed_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.surveyId, climateSurvey),
  reference(table.seriesId, climateSeries),
  foreignKey({ name: 'climate_round_comparison_round_id_fk', columns: [table.organizationId, table.comparisonRoundId], foreignColumns: [table.organizationId, table.id] }),
  index('climate_round_survey_idx').on(table.organizationId, table.surveyId),
  index('climate_round_state_idx').on(table.organizationId, table.state),
  unique('climate_round_suggestion_month_unique').on(table.organizationId, table.seriesId, table.suggestionMonth),
]);

export const climateRoundAudience = tenantTable('climate_round_audience', {
  roundId: idColumn('round_id').notNull(),
  personId: idColumn('person_id').notNull(),
  relationshipId: classified(idColumn('relationship_id'), 'employment'),
  channel: classified(enumColumn('channel', CHANNELS).notNull(), 'employment'),
  reason: classified(enumColumn('reason', UNREACHABLE_REASONS), 'employment'),
  admissionId: classified(idColumn('admission_id'), 'employment'),
  invitedAt: instantColumn('invited_at'),
  sharedReportingGroupId: classified(idColumn('shared_reporting_group_id'), 'employment'),
}, (table, { reference }) => [
  reference(table.roundId, climateRound),
  reference(table.sharedReportingGroupId, climateReportingGroup),
  unique('climate_round_audience_person_unique').on(table.organizationId, table.roundId, table.personId),
  index('climate_round_audience_person_idx').on(table.organizationId, table.personId),
]);

export const climateReportingGroup = tenantTable('climate_reporting_group', {
  roundId: idColumn('round_id').notNull(),
  unitTopId: idColumn('unit_top_id').notNull(),
  /** Child unit ids merged, and `direct` for the people assigned to the `unit_top` unit itself. */
  members: jsonb('members').$type<readonly string[]>().notNull(),
  residual: boolean('residual').notNull().default(false),
  admitted: integer('admitted').notNull(),
}, (table, { reference }) => [
  reference(table.roundId, climateRound),
]);
