/**
 * The unit tree, as access needs it: a Grant over units covers every unit under them today, for a
 * record's own unit (`scopesOf`) and for a reach row's own unit. Served by `org`
 * from the composition root (`registerUnitTree`); asking with units and nobody serving it is
 * `unsupported`.
 */
import { HuvelaError } from '../errors';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import type { LocalDate } from '../time';

/** The unit tree, as access needs it. */
export interface UnitTreePort {
  /** The units asked and every unit under them on the date, each once. */
  descendants(ctx: OperationContext, input: { readonly unitIds: readonly Id[]; readonly on: LocalDate }): Promise<readonly Id[]>;
}

let served: UnitTreePort | null = null;

/** Registers the adapter, from a composition file. Returns what puts the previous one back, for tests. */
export function registerUnitTree(port: UnitTreePort): () => void {
  const previous = served;
  served = port;
  return () => {
    if (served === port) served = previous;
  };
}

/** The units asked and every unit under them on the date, sorted and once each; none asked: none. */
export async function unitsUnder(ctx: OperationContext, unitIds: readonly Id[], on: LocalDate): Promise<readonly Id[]> {
  if (unitIds.length === 0) return [];
  if (served === null) throw new HuvelaError('unsupported', { message: 'No adapter serves the unit tree' });
  return [...new Set(await served.descendants(ctx, { unitIds, on }))].sort();
}
