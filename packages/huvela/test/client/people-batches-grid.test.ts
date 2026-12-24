/**
 * The pure rules of the batch preview's grid: rows and changed-field columns, errors pinned to the
 * top, the counts of the bar and the next error for `]`.
 */
import { describe, expect, it } from 'vitest';
import { batchGrid, nextError, rowsWithStatus, statusCounts } from '../../app/areas/people/movements/batches/grid';
import type { BatchRowView, Finding } from '../../app/areas/people/movements/batches/types';

const error: Finding = { severity: 'error', group: 'movement', field: [], labelKey: 'x.transfer_moves_nothing' };
const warning: Finding = { severity: 'warning', group: 'review', field: [], labelKey: 'x.night_shift' };

function row(id: string, input: { findings?: Finding[]; stale?: boolean; unit?: [string | null, string]; job?: [string, string] } = {}): BatchRowView {
  const entries = [
    ...(input.unit ? [{ field: 'unitId', before: input.unit[0], after: input.unit[1] }] : []),
    ...(input.job ? [{ field: 'jobId', before: input.job[0], after: input.job[1] }] : []),
  ];
  return {
    movementId: `m-${id}`,
    relationshipId: id,
    personId: `p-${id}`,
    displayName: id,
    legalEntityId: 'le',
    legalEntityName: 'Taruvel',
    movementState: 'draft',
    stale: input.stale ?? false,
    groups: entries.length > 0 ? [{ code: 'assignment', labelKey: 'huvela.assignment', entries }] : [],
    findings: input.findings ?? [],
    recordsOnly: false,
  };
}

const ROWS = [
  row('ana', { unit: ['production', 'maintenance'] }),
  row('bia', { findings: [error, error] }),
  row('caio', { unit: ['production', 'maintenance'], job: ['operator', 'technician'], findings: [warning] }),
  row('davi', { findings: [error] }),
  row('eva', { unit: [null, 'maintenance'], stale: true }),
];

describe('the batch grid', () => {
  it('makes one column per changed field, in the order they first appear', () => {
    const grid = batchGrid(ROWS);
    expect(grid.columns.map(column => column.key)).toEqual(['assignment.unitId', 'assignment.jobId']);
    expect(grid.columns[0]).toMatchObject({ group: 'assignment', groupLabelKey: 'huvela.assignment', field: 'unitId' });
  });

  it('pins the rows with errors to the top and keeps the batch\'s order otherwise', () => {
    const grid = batchGrid(ROWS);
    expect(grid.rows.map(item => `${item.row.relationshipId}:${item.status}`)).toEqual(['bia:error', 'davi:error', 'ana:ok', 'caio:warning', 'eva:warning']);
    expect(grid.rows[0]!.errors).toHaveLength(2);
    expect(grid.rows.find(item => item.row.relationshipId === 'caio')!.warnings).toEqual([warning]);
  });

  it('gives each changed field its before and after, and no cell where the row changes nothing', () => {
    const caio = batchGrid(ROWS).rows.find(item => item.row.relationshipId === 'caio')!;
    expect(caio.cells['assignment.unitId']).toEqual({ before: 'production', after: 'maintenance', changed: true });
    expect(batchGrid(ROWS).rows.find(item => item.row.relationshipId === 'ana')!.cells['assignment.jobId']).toBeUndefined();
    expect(batchGrid([row('x', { unit: ['same', 'same'] })]).rows[0]!.cells['assignment.unitId']!.changed).toBe(false);
  });

  it('counts the rows each way and filters by status', () => {
    const rows = batchGrid(ROWS).rows;
    expect(statusCounts(rows)).toEqual({ total: 5, error: 2, warning: 2, ok: 1 });
    expect(rowsWithStatus(rows, 'warning').map(item => item.row.relationshipId)).toEqual(['caio', 'eva']);
    expect(rowsWithStatus(rows, null)).toHaveLength(5);
  });

  it('jumps to the next row with an error, wrapping round', () => {
    const rows = batchGrid(ROWS).rows;
    expect(nextError(rows, null)).toBe('m-bia');
    expect(nextError(rows, 'm-bia')).toBe('m-davi');
    expect(nextError(rows, 'm-davi')).toBe('m-bia');
    expect(nextError(rows, 'm-caio')).toBe('m-bia');
    expect(nextError(batchGrid([row('ana')]).rows, null)).toBeNull();
  });
});
