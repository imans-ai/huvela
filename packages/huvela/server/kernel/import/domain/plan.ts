/**
 * The planning rules of an Import Run. Pure.
 *
 * - `orderSheets`: sheets in dependency order (a sheet after every sheet of the run it depends on),
 *   or the cycle that makes an order impossible.
 * - `classifyRow`: create, update or unchanged, from the row's match key and the existing records.
 * - `duplicateKeys`: rows of one sheet that share a match key.
 * - `revertRefusal`: whether a run may be reverted, before asking the owners.
 */
import type { CellValue } from './columns';

export interface SheetDependencies {
  readonly code: string;
  readonly dependsOn?: readonly string[];
}

/**
 * The run's sheets in dependency order: a dependency outside the run is not waited for (the records
 * may already exist). Ties keep the order given. A cycle is returned as the codes along it.
 */
export function orderSheets(sheets: readonly SheetDependencies[]): { order: string[] } | { cycle: string[] } {
  const inRun = new Map(sheets.map(sheet => [sheet.code, sheet]));
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (code: string, path: string[]): string[] | null => {
    const mark = state.get(code);
    if (mark === 'done') return null;
    if (mark === 'visiting') return [...path.slice(path.indexOf(code)), code];
    state.set(code, 'visiting');
    for (const dependency of inRun.get(code)?.dependsOn ?? []) {
      if (!inRun.has(dependency)) continue;
      const cycle = visit(dependency, [...path, code]);
      if (cycle) return cycle;
    }
    state.set(code, 'done');
    order.push(code);
    return null;
  };
  for (const sheet of sheets) {
    const cycle = visit(sheet.code, []);
    if (cycle) return { cycle };
  }
  return { order };
}

/** Values compared for a match key: text without case or surrounding spaces. */
export function keyOf(matchKeys: readonly string[], values: Readonly<Record<string, CellValue>>): string {
  return JSON.stringify(matchKeys.map((code) => {
    const value = values[code];
    return typeof value === 'string' ? value.trim().toLowerCase() : value ?? null;
  }));
}

/** One field an update changes, as the file and the record hold it. */
export interface FieldChange {
  readonly column: string;
  readonly from: CellValue;
  readonly to: CellValue;
}

/** An existing record, as a sheet presents it: its reference and its values by column code. */
export interface ExistingRecord<R> {
  readonly ref: R;
  readonly values: Readonly<Record<string, CellValue>>;
}

export type Classification<R>
  = | { readonly action: 'create' }
    | { readonly action: 'update'; readonly existing: ExistingRecord<R>; readonly changes: readonly FieldChange[] }
    | { readonly action: 'unchanged'; readonly existing: ExistingRecord<R> };

const same = (a: CellValue, b: CellValue) => (typeof a === 'string' && typeof b === 'string' ? a.trim() === b.trim() : a === b);

/**
 * Create, update or unchanged: the record whose match key equals the row's, and the columns whose
 * value differs. An empty cell of an optional column leaves the record's value as it is (a file
 * never clears a value by leaving it out); match key columns never count as changes.
 */
export function classifyRow<R>(input: {
  matchKeys: readonly string[];
  columns: readonly string[];
  values: Readonly<Record<string, CellValue>>;
  existing: readonly ExistingRecord<R>[];
}): Classification<R> {
  const key = keyOf(input.matchKeys, input.values);
  const found = input.existing.find(record => keyOf(input.matchKeys, record.values) === key);
  if (!found) return { action: 'create' };
  const changes: FieldChange[] = [];
  for (const column of input.columns) {
    if (input.matchKeys.includes(column)) continue;
    const to = input.values[column] ?? null;
    if (to === null) continue;
    const from = found.values[column] ?? null;
    if (!same(from, to)) changes.push({ column, from, to });
  }
  return changes.length === 0 ? { action: 'unchanged', existing: found } : { action: 'update', existing: found, changes };
}

/** The row numbers of a sheet's rows that share a match key with an earlier row, with that row. */
export function duplicateKeys(matchKeys: readonly string[], rows: readonly { rowNumber: number; values: Readonly<Record<string, CellValue>> }[]): Map<number, number> {
  const first = new Map<string, number>();
  const duplicates = new Map<number, number>();
  for (const row of rows) {
    if (matchKeys.some(code => row.values[code] === null || row.values[code] === undefined)) continue;
    const key = keyOf(matchKeys, row.values);
    const earlier = first.get(key);
    if (earlier === undefined) first.set(key, row.rowNumber);
    else duplicates.set(row.rowNumber, earlier);
  }
  return duplicates;
}

export type RevertRefusal = 'not_committed' | 'updated_records' | 'not_revertible';

/**
 * Whether a run may be reverted, before asking the owners: only a committed run, whose rows created
 * or left records unchanged (an update is never undone: corrections are ordinary commands), and
 * whose sheets of created records can each undo a creation. Whether anything else has touched a
 * created record since is then the owner's own version check, record by record.
 */
export function revertRefusal(input: {
  state: string;
  updated: number;
  createdSheets: readonly string[];
  undoable: (sheet: string) => boolean;
}): RevertRefusal | null {
  if (input.state !== 'committed') return 'not_committed';
  if (input.updated > 0) return 'updated_records';
  if (input.createdSheets.some(sheet => !input.undoable(sheet))) return 'not_revertible';
  return null;
}
