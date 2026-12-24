/**
 * Property tests of the joint rule over generated tables: one dimension, a nested pair and a free
 * pair, with random sizes, minimums, known-empty cells, items, bands and detail. The checks are
 * written from the statement of the rule and do not reuse the kernel's code: equations are rebuilt
 * from the cells, and exact recovery is checked by a separate floating-point rank test.
 */
import { describe, expect, it } from 'vitest';
import { candidateCells } from './cells';
import { type CandidateCell, type DisclosureResult, type DisclosureTable, decideTable } from './joint';

function generator(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const int = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  const pick = <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)]!;
  return { next, int, pick };
}

type Shape = 'one' | 'nested' | 'free';

function generatedTable(seed: number): DisclosureTable {
  const random = generator(seed);
  const shape = random.pick<Shape>(['one', 'nested', 'free']);
  const aValues = Array.from({ length: random.int(2, 4) }, (_, index) => `a${index}`);
  const bFor = (a: string) => Array.from({ length: random.int(2, 4) }, (_, index) => (shape === 'nested' ? `${a}-b${index}` : `b${index}`));
  const freeB = bFor('');
  const combos: Record<string, string>[] = shape === 'one'
    ? aValues.map(a => ({ a }))
    : aValues.flatMap(a => (shape === 'free' ? freeB : bFor(a)).map(b => ({ a, b })));
  const rows: { id: string; group: Record<string, string> }[] = [];
  const expected: { group: Record<string, string>; admitted: number }[] = [];
  for (const group of combos) {
    const count = random.next() < 0.4 ? random.int(0, 4) : random.int(3, 14);
    for (let index = 0; index < count; index += 1) rows.push({ id: `r${rows.length}`, group });
    expected.push({ group, admitted: count === 0 && random.next() < 0.5 ? 0 : count + random.int(0, 2) });
  }
  const views = shape === 'one'
    ? [{ key: 'by_a', groupBy: ['a'] }]
    : shape === 'nested'
      ? [{ key: 'by_a', groupBy: ['a'] }, { key: 'by_ab', groupBy: ['a', 'b'] }]
      : [{ key: 'by_a', groupBy: ['a'] }, { key: 'by_b', groupBy: ['b'] }, { key: 'by_ab', groupBy: ['a', 'b'] }];
  const dimensions = [{ code: 'a', minimum: random.pick([undefined, 5, 7]) }, ...(shape === 'one' ? [] : [{ code: 'b', minimum: random.pick([undefined, 5, 7]) }])];
  const items = Array.from({ length: random.int(0, 2) }, (_, index) => {
    const skewed = random.next() < 0.3;
    const bands: Record<string, string> = {};
    for (const row of rows) {
      if (random.next() < 0.8) bands[row.id] = skewed ? 'unfavourable' : random.pick(['favourable', 'neutral', 'unfavourable']);
    }
    return { key: `item${index}`, bands };
  });
  return {
    minimum: { family: random.int(3, 6) },
    dimensions,
    ...(random.next() < 0.7 ? { views } : {}),
    cells: candidateCells({ views, rows, expected }),
    items,
    ...(random.next() < 0.5 ? { detailMinimum: 10 } : {}),
  };
}

interface Equation {
  parent: CandidateCell;
  children: CandidateCell[];
}

const membersOf = (cell: CandidateCell) => (typeof cell.members === 'number' ? [] : cell.members);

function equationsAmong(cells: readonly CandidateCell[]): Equation[] {
  const equations: Equation[] = [];
  for (const parent of cells) {
    const fixed = Object.keys(parent.fixed);
    for (const code of ['a', 'b']) {
      if (fixed.includes(code)) continue;
      const children = cells.filter((cell) => {
        const keys = Object.keys(cell.fixed);
        return keys.length === fixed.length + 1 && keys.includes(code) && fixed.every(key => cell.fixed[key] === parent.fixed[key]);
      });
      if (children.length > 0) equations.push({ parent, children });
    }
  }
  return equations;
}

/** Floating-point rank of a matrix, by elimination with partial pivoting. */
function rank(matrix: number[][]): number {
  const rows = matrix.map(row => [...row]);
  let found = 0;
  const width = rows[0]?.length ?? 0;
  for (let column = 0; column < width && found < rows.length; column += 1) {
    let best = found;
    for (let at = found; at < rows.length; at += 1) if (Math.abs(rows[at]![column]!) > Math.abs(rows[best]![column]!)) best = at;
    if (Math.abs(rows[best]![column]!) < 1e-9) continue;
    [rows[found], rows[best]] = [rows[best]!, rows[found]!];
    for (let at = found + 1; at < rows.length; at += 1) {
      const factor = rows[at]![column]! / rows[found]![column]!;
      const target = rows[at]!;
      const pivot = rows[found]!;
      for (let index = column; index < width; index += 1) target[index] = target[index]! - factor * pivot[index]!;
    }
    found += 1;
  }
  return found;
}

/** The checks of one run: `exact(cell)` says whether the run publishes the cell's exact figures. */
function checkRun(label: string, cells: readonly CandidateCell[], sizeOf: (cell: CandidateCell) => number, setOf: (cell: CandidateCell) => Set<string>, exact: (cell: CandidateCell) => boolean, threshold: (cell: CandidateCell) => number) {
  const knownEmpty = (cell: CandidateCell) => cell.admitted === 0;
  const counted = (cell: CandidateCell) => !exact(cell) && !knownEmpty(cell);
  const equations = equationsAmong(cells);
  for (const { parent, children } of equations) {
    const hidden = [parent, ...children].filter(counted);
    expect(hidden.length, `${label}: an equation of ${parent.key} keeps exactly one hidden member`).not.toBe(1);
    if (!exact(parent)) continue;
    const hiddenChildren = children.filter(counted);
    if (hiddenChildren.length === 0) continue;
    const mass = hiddenChildren.reduce((sum, child) => sum + sizeOf(child), 0);
    expect(mass, `${label}: the hidden children of ${parent.key} stay under their minimum`).toBeGreaterThanOrEqual(Math.max(...hiddenChildren.map(threshold)));
  }

  const shown = cells.filter(exact);
  for (let i = 0; i < shown.length; i += 1) {
    for (let j = i + 1; j < shown.length; j += 1) {
      const a = setOf(shown[i]!);
      const b = setOf(shown[j]!);
      const needed = Math.max(threshold(shown[i]!), threshold(shown[j]!));
      const aOnly = [...a].filter(member => !b.has(member)).length;
      const bOnly = [...b].filter(member => !a.has(member)).length;
      expect(aOnly === 0 || aOnly >= needed, `${label}: ${shown[i]!.key} minus ${shown[j]!.key}`).toBe(true);
      expect(bOnly === 0 || bOnly >= needed, `${label}: ${shown[j]!.key} minus ${shown[i]!.key}`).toBe(true);
    }
  }

  // No hidden cell is fixed by any combination of the released equations.
  const unknowns = cells.filter(counted);
  if (unknowns.length === 0) return;
  const column = new Map(unknowns.map((cell, index) => [cell.key, index]));
  const matrix: number[][] = [];
  for (const { parent, children } of equations) {
    const row = unknowns.map(() => 0);
    const parentColumn = column.get(parent.key);
    if (parentColumn !== undefined) row[parentColumn] = 1;
    for (const child of children) {
      const childColumn = column.get(child.key);
      if (childColumn !== undefined) row[childColumn] = -1;
    }
    if (row.some(value => value !== 0)) matrix.push(row);
  }
  // Cells with the same contributors and admitted people are known to be equal (a nested pair).
  const signature = (cell: CandidateCell) => JSON.stringify([[...membersOf(cell)].sort(), cell.admitted]);
  for (let i = 0; i < unknowns.length; i += 1) {
    for (let j = i + 1; j < unknowns.length; j += 1) {
      if (signature(unknowns[i]!) !== signature(unknowns[j]!)) continue;
      const row = unknowns.map(() => 0);
      row[i] = 1;
      row[j] = -1;
      matrix.push(row);
    }
  }
  if (matrix.length === 0) return;
  const base = rank(matrix);
  unknowns.forEach((cell, index) => {
    const unit = unknowns.map((_, at) => (at === index ? 1 : 0));
    expect(rank([...matrix, unit]), `${label}: ${cell.key} can be recovered exactly`).toBeGreaterThan(base);
  });
}

function checkResult(table: DisclosureTable, result: DisclosureResult) {
  const all = table.cells;
  const minimumOf = (cell: CandidateCell) => result.minimums[cell.key]!;
  const total = all.find(cell => Object.keys(cell.fixed).length === 0)!;
  const totalShown = result.cells[total.key]?.decision === 'shown';
  expect(result.outcome).toBe(totalShown ? 'released' : 'insufficient');
  if (!totalShown) {
    expect(Object.values(result.cells).every(decision => decision.decision === 'hidden')).toBe(true);
    for (const item of table.items ?? []) expect(Object.values(result.items[item.key] ?? {}).every(decision => decision.decision === 'hidden')).toBe(true);
    return;
  }
  const released = all.filter(cell => result.cells[cell.key]?.reason !== 'view_insufficient');
  const visible = (cell: CandidateCell) => result.cells[cell.key]?.decision === 'shown';
  const set = (cell: CandidateCell) => new Set(membersOf(cell));
  checkRun('visibility', released, cell => membersOf(cell).length, set, visible, minimumOf);

  for (const item of table.items ?? []) {
    const decisions = result.items[item.key]!;
    const answered = (cell: CandidateCell) => new Set(membersOf(cell).filter(member => item.bands[member] !== undefined));
    const size = (cell: CandidateCell) => answered(cell).size;
    for (const cell of released) {
      if (!visible(cell)) expect(decisions[cell.key]?.decision).toBe('hidden');
    }
    checkRun(`${item.key} visibility`, released, size, answered, cell => decisions[cell.key]?.decision !== 'hidden', minimumOf);
    if (table.detailMinimum !== undefined) {
      const detail = table.detailMinimum;
      checkRun(`${item.key} detail`, released, size, answered, cell => decisions[cell.key]?.decision === 'shown', cell => Math.max(detail, minimumOf(cell)));
    }
    // One band: where a parent is shown, its hidden children's answers are not all in one band.
    for (const { parent, children } of equationsAmong(released)) {
      if (decisions[parent.key]?.decision === 'hidden') continue;
      const hidden = children.filter(child => decisions[child.key]?.decision === 'hidden' && child.admitted !== 0);
      const bands = new Set(hidden.flatMap(child => [...answered(child)].map(member => item.bands[member]!)));
      expect(bands.size, `${item.key}: the hidden children of ${parent.key} answered in one band`).not.toBe(1);
    }
  }
}

function shuffled<T>(values: readonly T[], seed: number): T[] {
  const random = generator(seed);
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = random.int(0, index);
    [copy[index], copy[other]] = [copy[other]!, copy[index]!];
  }
  return copy;
}

describe('the joint rule over generated tables', () => {
  const seeds = Array.from({ length: 300 }, (_, index) => index + 1);

  it('never leaves a hidden cell recoverable from released cells, in any run', () => {
    for (const seed of seeds) {
      const table = generatedTable(seed);
      checkResult(table, decideTable(table));
    }
  });

  it('reaches the same fixed point whatever the order of the cells and items', () => {
    for (const seed of seeds.slice(0, 100)) {
      const table = generatedTable(seed);
      const reordered = { ...table, cells: shuffled(table.cells, seed * 7), items: shuffled(table.items ?? [], seed * 11) };
      expect(decideTable(reordered)).toEqual(decideTable(table));
    }
  });

  it('makes a table with a hidden total insufficient, and hides everything in it', () => {
    let insufficient = 0;
    for (const seed of seeds) {
      const table = { ...generatedTable(seed), minimum: { family: seed % 3 === 0 ? 40 : 5 } };
      const result = decideTable(table);
      const total = table.cells.find(cell => Object.keys(cell.fixed).length === 0)!;
      expect(result.outcome).toBe(result.cells[total.key]?.decision === 'hidden' ? 'insufficient' : 'released');
      if (result.outcome === 'insufficient') insufficient += 1;
      checkResult(table, result);
    }
    expect(insufficient).toBeGreaterThan(0);
  });
});
