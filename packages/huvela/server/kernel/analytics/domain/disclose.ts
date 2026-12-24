import { type AggregateFamily, type AggregateReason, aggregateDecisions, cellKey } from '../../disclosure';
import type { PipelineCell, PipelineOutput } from './pipeline';

/** Additive component families. A part without a dimension is repeated, not added along it. */
export function componentFamilies(cells: readonly PipelineCell[], dimensions: readonly string[], known: readonly string[] = []): AggregateFamily[] {
  const keys = new Map(cells.map(cell => [cellKey(cell.coordinates), cell.key]));
  const families = new Map<string, { parent: string; children: string[]; knownParent: boolean }>();
  for (const child of cells) {
    for (const dimension of Object.keys(child.coordinates)) {
      if (!dimensions.includes(dimension)) continue;
      const parent = keys.get(cellKey(Object.fromEntries(Object.entries(child.coordinates).filter(([code]) => code !== dimension))));
      if (parent === undefined) continue;
      const key = JSON.stringify([parent, dimension]);
      const family = families.get(key) ?? { parent, children: [], knownParent: known.includes(dimension) };
      family.children.push(child.key);
      families.set(key, family);
    }
  }
  return [...families.values()];
}

export function discloseBuckets(input: {
  readonly output: PipelineOutput;
  readonly minimum: number;
  readonly money: boolean;
  readonly dominance: boolean;
  readonly previous: readonly (readonly PipelineCell[])[];
  readonly hasDenominator: boolean;
  readonly organizationOnly: boolean;
}): ReadonlyMap<string, AggregateReason> {
  const byBucket = new Map<string, PipelineCell[]>();
  for (const cell of input.output.cells) {
    const list = byBucket.get(cell.bucket.key) ?? [];
    list.push(cell);
    byBucket.set(cell.bucket.key, list);
  }
  const decisions = new Map<string, AggregateReason>();
  let index = 0;
  for (const cells of byBucket.values()) {
    const previous = new Map((input.previous[index++] ?? []).map(cell => [cellKey(cell.coordinates), [...cell.numeratorPersons]]));
    const groups = input.output.partDimensions;
    const dimensions = [...new Set([...groups.numerator, ...groups.denominator])];
    const candidates = cells.map(cell => ({
      key: cell.key,
      members: [...cell.numeratorPersons],
      contributions: input.dominance ? cell.contributions : undefined,
      previous: input.money ? previous.get(cellKey(cell.coordinates)) ?? [] : undefined,
    }));
    const seed = input.hasDenominator
      ? aggregateDecisions({
          minimum: { family: input.minimum },
          cells: cells.map(cell => ({ key: cell.key, members: [...cell.denominatorPersons] })),
        })
      : undefined;
    const known = input.organizationOnly ? ['separation_class'] : [];
    for (const [key, reason] of aggregateDecisions({ minimum: { family: input.minimum }, cells: candidates, families: componentFamilies(cells, dimensions, known), seed })) {
      decisions.set(key, reason);
    }
  }
  return decisions;
}
