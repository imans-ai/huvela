/**
 * Tables of operation group `results` of the `climate` area, in the
 * `huvela` schema (ADR 0013), prefixed `climate_`. Re-exported by the area's `schema.ts`. Both are
 * insert-only (immutable): a stage is never taken back and a signal never changes once its Release
 * is stored.
 *
 * - `climate_result_stage`: the sharing stages a released Round reached after `owners` (where it
 *   stands at close): `leadership`, `managers`, `everyone`, each once, with when and by whom.
 * - `climate_drop_signal`: a Drop Signal of a Release against the previous released Round of its
 *   Series: the view and cell (its group values and comparison key), the metric (`enps` or a Theme)
 *   and the two released values. No count and nobody's identity.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { climateRound } from '../rounds/schema';

/** The stages recorded after `owners`, in order. */
export const RECORDED_STAGES = ['leadership', 'managers', 'everyone'] as const;
export type RecordedStage = (typeof RECORDED_STAGES)[number];

export const climateResultStage = tenantTable('climate_result_stage', {
  roundId: idColumn('round_id').notNull(),
  stage: enumColumn('stage', RECORDED_STAGES).notNull(),
  advancedAt: instantColumn('advanced_at').notNull(),
  advancedBy: classified(text('advanced_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.roundId, climateRound),
  unique('climate_result_stage_unique').on(table.organizationId, table.roundId, table.stage),
]);

export const climateDropSignal = tenantTable('climate_drop_signal', {
  roundId: idColumn('round_id').notNull(),
  previousRoundId: idColumn('previous_round_id').notNull(),
  view: text('view').notNull(),
  /** The engine's key of the cell in the current Release. */
  cellKey: text('cell_key').notNull(),
  /** The cell's comparison key: the same group with the same composition in both Rounds. */
  match: text('match').notNull(),
  group: jsonb('group').$type<Readonly<Record<string, string | null>>>().notNull(),
  /** `enps`, or the code of a Theme. */
  metric: text('metric').notNull(),
  previousValue: integer('previous_value').notNull(),
  currentValue: integer('current_value').notNull(),
  computedAt: instantColumn('computed_at').notNull(),
}, (table, { reference }) => [
  reference(table.roundId, climateRound),
  reference(table.previousRoundId, climateRound),
  unique('climate_drop_signal_unique').on(table.organizationId, table.roundId, table.cellKey, table.metric),
  index('climate_drop_signal_round_idx').on(table.organizationId, table.roundId),
]);
