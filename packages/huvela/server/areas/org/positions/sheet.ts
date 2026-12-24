/**
 * The Positions import sheet (ADR 0018; the session log's sheet order: units, Jobs, Cost Centres,
 * then Positions). Matched by number; the unit by its name on the run's cutover date, the Job by
 * its code and the Establishment by its registration number. The plan is made of `savePosition`
 * only, so every rule of a Position applies to an imported one; rows are refused while position
 * management is off. Holders are not imported here: an imported Assignment references its Position
 * through the relationships sheet.
 */
import { type CellValue, type ExistingRecord, type RecordRef, type RowPlan, type SheetColumn, type SheetDefinition, classifyRow, commandStep, planRows } from '../../../kernel/import';
import type { Id } from '../../../kernel/ids';
import { listEstablishments } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { listJobs } from '../structure/jobs';
import { unitTree } from '../structure/units';
import { capacityText } from './domain/capacity';
import { POSITIONS_KEY, refusePosition } from './kinds';
import { positionManagementOn, positionsOn, savePosition } from './positions';
import { POSITION_STATES, type PositionState } from './schema';

export const POSITIONS_SHEET = 'org.positions';

const header = (code: string) => `${POSITIONS_KEY}.sheet.columns.${code}`;

const COLUMNS: readonly SheetColumn[] = [
  { code: 'number', type: 'text', dataClass: null, required: true, headerKey: header('number'), maxLength: 32 },
  { code: 'title', type: 'text', dataClass: null, required: true, headerKey: header('title'), maxLength: 200 },
  { code: 'unit', type: 'text', dataClass: null, required: true, headerKey: header('unit'), maxLength: 200 },
  { code: 'job_code', type: 'text', dataClass: null, required: true, headerKey: header('job_code'), maxLength: 32 },
  { code: 'establishment', type: 'text', dataClass: null, required: true, headerKey: header('establishment'), maxLength: 32 },
  { code: 'capacity', type: 'decimal', dataClass: null, required: true, headerKey: header('capacity') },
  { code: 'state', type: 'option', dataClass: null, required: true, headerKey: header('state'), options: POSITION_STATES },
  { code: 'overlap_until', type: 'date', dataClass: null, headerKey: header('overlap_until') },
];

const text = (value: CellValue | undefined) => (value === null || value === undefined ? '' : String(value).trim());
const digits = (value: string) => value.replace(/\D/g, '');
const fold = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

export const positionsSheet: SheetDefinition = {
  code: POSITIONS_SHEET,
  module: 'org',
  labelKey: `${POSITIONS_KEY}.sheet.label`,
  columns: COLUMNS,
  matchKeys: ['number'],
  dependsOn: ['org.units', 'org.jobs', 'structure.establishments'],
  async plan(ctx, rows, context) {
    const on = context.cutoverDate;
    const enabled = await positionManagementOn(ctx);
    const tree = await unitTree(ctx, { on });
    const jobs = await listJobs(ctx, { on, includeInactive: true });
    const establishments = await listEstablishments(ctx, { on, includeInactive: true });
    const existing: ExistingRecord<RecordRef>[] = (enabled ? await positionsOn(ctx, { on, includeClosed: true }) : []).map(view => ({
      ref: { kind: 'org_position', id: view.id, version: view.version },
      values: {
        number: view.number,
        title: view.title,
        unit: view.unitName,
        job_code: view.jobCode,
        establishment: null,
        capacity: view.capacity,
        state: view.state,
        overlap_until: view.overlapUntil,
      },
    }));
    return planRows(rows, async (row): Promise<RowPlan> => {
      if (!enabled) throw refusePosition('domain_rule_violated', 'positions_off', null);
      const unitName = fold(text(row.values.unit));
      const units = tree.units.filter(unit => fold(unit.name) === unitName);
      if (units.length !== 1) throw refusePosition('invalid_input', units.length === 0 ? 'sheet_unit_unknown' : 'sheet_unit_ambiguous', ['unit']);
      const job = jobs.find(item => item.code === text(row.values.job_code).toUpperCase());
      if (!job) throw refusePosition('invalid_input', 'job_unknown', ['jobId']);
      const registration = digits(text(row.values.establishment)) || text(row.values.establishment);
      const establishment = establishments.find(place => place.registrationNumber === registration || digits(place.registrationNumber) === registration);
      if (!establishment) throw refusePosition('invalid_input', 'establishment_unknown', ['establishmentId']);
      const capacity = capacityText(text(row.values.capacity));
      if (capacity === null) throw refusePosition('invalid_input', 'capacity_invalid', ['capacity']);
      const overlap = text(row.values.overlap_until);
      const input = {
        number: text(row.values.number),
        title: text(row.values.title),
        unitId: units[0]!.id as Id,
        jobId: job.id,
        establishmentId: establishment.id,
        capacity,
        state: text(row.values.state) as PositionState,
        overlapUntil: overlap ? LocalDate.parse(overlap) : null,
        validFrom: on,
      };
      const values: Record<string, CellValue> = { ...row.values, number: input.number.toUpperCase(), capacity, establishment: null };
      const outcome = classifyRow({ matchKeys: ['number'], columns: COLUMNS.map(column => column.code), values, existing });
      if (outcome.action === 'create') {
        return {
          action: 'create',
          step: commandStep(savePosition, input, { created: detail => ({ kind: 'org_position', id: detail.id, version: detail.version }) }),
        };
      }
      if (outcome.action === 'unchanged') return { action: 'unchanged', ref: outcome.existing.ref };
      const { ref } = outcome.existing;
      return {
        action: 'update',
        ref,
        changes: outcome.changes,
        step: commandStep(savePosition, { ...input, id: ref.id }, { options: { expectedVersion: ref.version ?? undefined } }),
      };
    });
  },
};
