/**
 * Tables of the `analytics` kernel module, in the `huvela` schema (ADR 0013), prefixed
 * `analytics_`. Re-exported by `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `analytics_data_version`: one counter per Organization and registered source (a Fact Source, a
 *   Dimension Source or the Population Spine), raised by the owner's write. The result cache keys
 *   on it, so a write makes every cached result that read the source stale.
 *
 * The registries are code, not tables. Results hold released evaluations; the Query Log holds
 * decision metadata only.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, instantColumn, localDateColumn, tenantTable } from '../../db/schema/columns';
import type { CoverRequest } from '../access';
import { TIERS } from './domain/definition';
import type { StandardScope } from './domain/explanation';
import type { EvaluateQuery, Evaluation, EvaluationPins } from './evaluate';

export const analyticsDataVersion = tenantTable('analytics_data_version', {
  /** The registered source's code (`people.spine`, `people.exits`). */
  source: text('source').notNull(),
  version: integer('version').notNull().default(0),
  changedAt: instantColumn('changed_at').notNull(),
}, table => [unique('analytics_data_version_source_unique').on(table.organizationId, table.source)]);

/** Publication checkpoints only. Protected cells and the member ledger stay in People. */
export const analyticsCompositionRelease = tenantTable('analytics_composition_release', {
  period: text('period').notNull(),
  publishedAt: instantColumn('published_at').notNull(),
}, table => [unique('analytics_composition_release_period_unique').on(table.organizationId, table.period)]);

const ACTORS = ['user', 'machine'] as const;
export const RESULT_KINDS = ['export', 'frozen', 'baseline', 'official_figure', 'delivery', 'alert'] as const;
export const LOG_KINDS = ['evaluate', 'export', 'release_read', 'refusal'] as const;

export const analyticsResult = tenantTable('analytics_result', {
  kind: enumColumn('kind', RESULT_KINDS).notNull(),
  monthEnd: localDateColumn('month_end'),
  reason: text('reason'),
  officialFigure: jsonb('official_figure').$type<import('./official-figures').OfficialFigure>(),
  queries: jsonb('queries').$type<readonly EvaluateQuery[]>().notNull(),
  evaluations: jsonb('evaluations').$type<readonly Evaluation[]>().notNull(),
  pins: jsonb('pins').$type<readonly (readonly EvaluationPins[])[]>().notNull(),
  requirements: jsonb('requirements').$type<readonly CoverRequest[]>().notNull(),
  signature: text('signature').notNull(),
  calculatedAt: instantColumn('calculated_at').notNull(),
  actorKind: enumColumn('actor_kind', ACTORS).notNull(),
  actorId: classified(text('actor_id').notNull(), 'directory'),
  actsAsUserId: classified(text('acts_as_user_id'), 'directory'),
  demo: boolean('demo').notNull().default(false),
}, table => [unique('analytics_result_month_unique').on(table.organizationId, table.monthEnd)]);

export const analyticsQueryLog = tenantTable('analytics_query_log', {
  kind: enumColumn('kind', LOG_KINDS).notNull(),
  occurredAt: instantColumn('occurred_at').notNull(),
  actorKind: enumColumn('actor_kind', ACTORS).notNull(),
  actorId: classified(text('actor_id').notNull(), 'directory'),
  actsAsUserId: classified(text('acts_as_user_id'), 'directory'),
  metric: text('metric'),
  version: integer('version'),
  scope: jsonb('scope').$type<StandardScope>(),
  dimensions: jsonb('dimensions').$type<readonly string[]>().notNull(),
  filters: jsonb('filters').$type<Readonly<Record<string, readonly string[]>>>().notNull(),
  referenceDate: localDateColumn('reference_date'),
  tier: enumColumn('tier', TIERS),
  cellsReturned: integer('cells_returned').notNull(),
  cellsSuppressed: integer('cells_suppressed').notNull(),
}, table => [index('analytics_query_log_at_idx').on(table.organizationId, table.occurredAt)]);
