/**
 * Tables of operation group `plans` of the `climate` area, in the `huvela` schema (ADR 0013),
 * prefixed `climate_`. Re-exported by the area's `schema.ts`.
 */
import { integer, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { climateRound } from '../rounds/schema';

export const VISIBILITIES = ['owners', 'group', 'organization'] as const;
export const OUTCOMES = ['improved', 'no_change', 'worse', 'not_measurable'] as const;

export const climatePlanFinding = tenantTable('climate_plan_finding', {
  planId: idColumn('plan_id').notNull(),
  roundId: idColumn('round_id').notNull(),
  cellKey: text('cell_key').notNull(),
  metricKind: enumColumn('metric_kind', ['theme', 'item']).notNull(),
  metricKey: text('metric_key').notNull(),
  heard: classified(text('heard').notNull(), 'directory'),
  objective: classified(text('objective').notNull(), 'directory'),
  willDo: classified(text('will_do').notNull(), 'directory'),
  visibility: enumColumn('visibility', VISIBILITIES).notNull(),
  outcome: enumColumn('outcome', OUTCOMES),
  version: integer('version').notNull().default(1),
  publishedAt: instantColumn('published_at'),
  closedAt: instantColumn('closed_at'),
}, (table, { reference }) => [
  reference(table.roundId, climateRound),
  unique('climate_plan_finding_plan_unique').on(table.organizationId, table.planId),
]);
