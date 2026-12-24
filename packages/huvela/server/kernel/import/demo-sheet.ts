/**
 * The demonstration sheet: remote Work Locations by name, so the engine can be seen end to end on a
 * demo Organization before the areas register their own sheets. Registered for every Organization
 * but offered only on demo Organizations (`demoOnly`).
 *
 * It is written the way any area writes a sheet: columns, a match key, a plan through the owner's
 * own query and commands (the structure module's `listWorkLocations`, `createWorkLocation`,
 * `changeWorkLocation`), and an undo (`deactivateWorkLocation`, run with the version the commit
 * left). It holds no personal data.
 */
import { changeWorkLocation, createWorkLocation, deactivateWorkLocation, listWorkLocations } from '../structure';
import { TimeZone } from '../time';
import type { CellValue, RowIssue, SheetColumn } from './domain/columns';
import { type ExistingRecord, classifyRow } from './domain/plan';
import type { RecordRef } from './schema';
import { type RowPlan, type SheetDefinition, type StagedRow, commandStep, planRows } from './sheets';

const COLUMNS: readonly SheetColumn[] = [
  { code: 'name', type: 'text', dataClass: null, required: true, headerKey: 'huvela.import.demo_sheet.columns.name', maxLength: 120 },
  { code: 'country', type: 'text', dataClass: null, required: true, headerKey: 'huvela.import.demo_sheet.columns.country', maxLength: 2 },
  { code: 'time_zone', type: 'text', dataClass: null, required: true, headerKey: 'huvela.import.demo_sheet.columns.time_zone', maxLength: 64 },
];

const text = (value: CellValue | undefined) => (typeof value === 'string' ? value : String(value ?? ''));

export const DEMO_SHEET_CODE = 'import.remote_work_locations';

export const demoSheet: SheetDefinition = {
  code: DEMO_SHEET_CODE,
  module: 'import',
  labelKey: 'huvela.import.demo_sheet.label',
  columns: COLUMNS,
  matchKeys: ['name'],
  demoOnly: true,
  modes: ['initial_load', 'changes'],
  async validate(_ctx, rows) {
    return rows.flatMap((row) => {
      const issues: { row: StagedRow; issue: RowIssue }[] = [];
      if (!/^[A-Za-z]{2}$/.test(text(row.values.country))) {
        issues.push({ row, issue: { column: 'country', code: 'huvela.import.demo_sheet.issues.country', severity: 'error' } });
      }
      if (!TimeZone.schema.safeParse(text(row.values.time_zone)).success) {
        issues.push({ row, issue: { column: 'time_zone', code: 'huvela.import.demo_sheet.issues.time_zone', severity: 'error' } });
      }
      return issues;
    });
  },
  async plan(ctx, rows) {
    const locations = await listWorkLocations(ctx, { includeInactive: false });
    const existing: ExistingRecord<RecordRef>[] = locations
      .filter(location => location.establishmentId === null && location.kind === 'remote')
      .map(location => ({
        ref: { kind: 'work_location', id: location.id, version: location.version },
        values: { name: location.name, country: location.jurisdiction?.country ?? null, time_zone: location.timeZone },
      }));
    return planRows(rows, async (row): Promise<RowPlan> => {
      const country = text(row.values.country).toUpperCase();
      const values: Record<string, CellValue> = { ...row.values, country };
      const outcome = classifyRow({ matchKeys: ['name'], columns: COLUMNS.map(column => column.code), values, existing });
      const input = { kind: 'remote' as const, name: text(values.name), country, timeZone: TimeZone.parse(text(values.time_zone)) };
      if (outcome.action === 'create') {
        return {
          action: 'create',
          step: commandStep(createWorkLocation, input, { created: view => ({ kind: 'work_location', id: view.id, version: view.version }) }),
        };
      }
      if (outcome.action === 'unchanged') return { action: 'unchanged', ref: outcome.existing.ref };
      const { ref } = outcome.existing;
      return {
        action: 'update',
        ref,
        changes: outcome.changes,
        step: commandStep(changeWorkLocation, { id: ref.id, country: input.country, timeZone: input.timeZone }, { options: { expectedVersion: ref.version ?? undefined } }),
      };
    });
  },
  undo(record) {
    return commandStep(deactivateWorkLocation, { id: record.id });
  },
};
