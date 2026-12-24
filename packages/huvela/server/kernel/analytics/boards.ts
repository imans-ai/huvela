/**
 * Boards: a registered Board is evaluated tile by tile for the viewer, each tile over the last
 * months up to the board's date, and rendered on the client by one generic tile component. A tile
 * the viewer cannot evaluate carries its error and the others still show; Released Cells are passed
 * through as their owner released them.
 */
import { HuvelaError, type ErrorCode } from '../errors';
import { type OperationContext, defineQuery } from '../http';
import { LocalDate } from '../time';
import type { StandardScope } from './domain/explanation';
import type { Period } from './domain/periods';
import { type Evaluation, evaluateMetric } from './evaluate';
import { logReleased } from './query-log';
import { type ReleasedCellsView, type TileDefinition, boardOf, releasedCellsOf } from './registry';

/** A tile as the client draws it. */
export type TileResult
  = | { readonly key: string; readonly kind: 'metric'; readonly metric: string; readonly labelKey: string | null; readonly display: TileDefinition['display']; readonly evaluation: Evaluation }
    | { readonly key: string; readonly kind: 'released'; readonly released: string; readonly labelKey: string; readonly display: 'table'; readonly cells: ReleasedCellsView }
    | { readonly key: string; readonly kind: 'error'; readonly labelKey: string | null; readonly error: { readonly code: ErrorCode; readonly i18nKey: string } };

export interface BoardResult {
  readonly code: string;
  readonly labelKey: string;
  readonly audience: string;
  readonly on: LocalDate;
  readonly scope: StandardScope;
  readonly tiles: readonly TileResult[];
}

/** The last `months` calendar months up to `on`, the month of `on` included and cut at it. */
export function tilePeriod(on: LocalDate, months: number): Period {
  return { from: LocalDate.startOfMonth(LocalDate.addMonths(on, -(months - 1))), to: on };
}

async function tileOf(ctx: OperationContext, tile: TileDefinition, on: LocalDate, scope: StandardScope): Promise<TileResult> {
  try {
    if ('released' in tile) {
      const registration = releasedCellsOf(tile.released);
      if (!registration) throw new HuvelaError('unsupported', { i18nKey: 'huvela.analytics.errors.no_released_cells', message: `analytics: no Released Cells ${tile.released}` });
      if (!ctx.can(registration.permission)) throw new HuvelaError('no_permission', { params: { permission: registration.permission } });
      const cells = await registration.read(ctx, { scope, period: tilePeriod(on, tile.months) });
      await logReleased(ctx, { code: registration.code, scope, referenceDate: on, cells: cells.cells });
      return { key: tile.key, kind: 'released', released: tile.released, labelKey: tile.labelKey ?? registration.labelKey, display: 'table', cells };
    }
    const evaluation = await evaluateMetric(ctx, {
      metric: tile.metric,
      dimensions: tile.dimensions ?? [],
      filters: tile.filters ?? {},
      period: tilePeriod(on, tile.months),
      granularity: tile.granularity,
      scope,
      compare: tile.compare ?? null,
    });
    return { key: tile.key, kind: 'metric', metric: tile.metric, labelKey: tile.labelKey ?? null, display: tile.display, evaluation };
  }
  catch (error) {
    if (!HuvelaError.is(error)) throw error;
    if ('released' in tile) await logReleased(ctx, { code: tile.released, scope, referenceDate: on });
    return { key: tile.key, kind: 'error', labelKey: tile.labelKey ?? null, error: { code: error.code, i18nKey: error.i18nKey } };
  }
}

/** Evaluates every tile of a registered Board for the viewer, on a date and a Standard Scope. */
export const evaluateBoard = defineQuery('analytics.evaluateBoard', async (ctx, input: { code: string; on: LocalDate; scope?: StandardScope | null }): Promise<BoardResult> => {
  const board = boardOf(input.code);
  if (!board) throw new HuvelaError('not_found', { params: { subject: 'board' }, message: `analytics: no Board ${input.code}` });
  if (!ctx.can(board.permission)) throw new HuvelaError('no_permission', { params: { permission: board.permission } });
  const scope = input.scope ?? { kind: 'organization' };
  const tiles: TileResult[] = [];
  for (const tile of board.tiles) tiles.push(await tileOf(ctx, tile, input.on, scope));
  return { code: board.code, labelKey: board.labelKey, audience: board.audience, on: input.on, scope, tiles };
});
