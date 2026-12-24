/**
 * The pure part of the batch preview's grid: the frozen membership as rows and the changed fields
 * as columns, each cell before and after; rows with errors pinned to the top (they block
 * submission), warnings kept inline; the counts of the bar above it; and the next error row for the
 * `]` key. No Nuxt or Vue runtime import; tested in `test/client/people-batches-grid.test.ts`.
 */
import type { BatchRowView, Finding } from './types';

/** How a row stands: an error blocks the batch; a warning (or a row whose basis changed) does not. */
export type RowStatus = 'error' | 'warning' | 'ok';
export const ROW_STATUSES = ['error', 'warning', 'ok'] as const satisfies readonly RowStatus[];

/** A changed field: one fact group's field. */
export interface GridColumn {
  readonly key: string;
  readonly group: string;
  readonly groupLabelKey: string;
  readonly field: string;
}

export interface GridCell {
  readonly before: unknown;
  readonly after: unknown;
  readonly changed: boolean;
}

export interface GridRow {
  readonly row: BatchRowView;
  readonly status: RowStatus;
  readonly errors: readonly Finding[];
  readonly warnings: readonly Finding[];
  /** By column key; a column the row does not change has no cell. */
  readonly cells: Readonly<Record<string, GridCell>>;
}

export interface BatchGrid {
  readonly columns: readonly GridColumn[];
  readonly rows: readonly GridRow[];
}

const same = (before: unknown, after: unknown) => JSON.stringify(before ?? null) === JSON.stringify(after ?? null);

/** The rows as a grid: columns in the order fields first appear, rows with errors first, otherwise in the batch's order. */
export function batchGrid(rows: readonly BatchRowView[]): BatchGrid {
  const columns = new Map<string, GridColumn>();
  const out = rows.map((row): GridRow => {
    const cells: Record<string, GridCell> = {};
    for (const group of row.groups) {
      for (const entry of group.entries) {
        const key = `${group.code}.${entry.field}`;
        if (!columns.has(key)) columns.set(key, { key, group: group.code, groupLabelKey: group.labelKey, field: entry.field });
        cells[key] = { before: entry.before, after: entry.after, changed: !same(entry.before, entry.after) };
      }
    }
    const errors = row.findings.filter(finding => finding.severity === 'error');
    const warnings = row.findings.filter(finding => finding.severity === 'warning');
    const status: RowStatus = errors.length > 0 ? 'error' : warnings.length > 0 || row.stale ? 'warning' : 'ok';
    return { row, status, errors, warnings, cells };
  });
  const pinned = [...out.filter(row => row.status === 'error'), ...out.filter(row => row.status !== 'error')];
  return { columns: [...columns.values()], rows: pinned };
}

/** How many rows stand each way, and in all. */
export function statusCounts(rows: readonly GridRow[]): Readonly<Record<RowStatus, number>> & { readonly total: number } {
  const count = (status: RowStatus) => rows.filter(row => row.status === status).length;
  return { total: rows.length, error: count('error'), warning: count('warning'), ok: count('ok') };
}

/** The rows of one status, or all of them. */
export function rowsWithStatus(rows: readonly GridRow[], status: RowStatus | null): GridRow[] {
  return status === null ? [...rows] : rows.filter(row => row.status === status);
}

/** The next row with an error after `current` (a Movement id), wrapping round; the first when nothing is current. `null` without errors. */
export function nextError(rows: readonly GridRow[], current: string | null): string | null {
  const errors = rows.filter(row => row.status === 'error').map(row => row.row.movementId);
  if (errors.length === 0) return null;
  const order = rows.map(row => row.row.movementId);
  const at = current === null ? -1 : order.indexOf(current);
  const after = errors.find(id => order.indexOf(id) > at);
  return after ?? errors[0] ?? null;
}
