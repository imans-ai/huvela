/**
 * The organisation's import sheets (ADR 0018): Cost Centres, units and Jobs, planned only from the
 * `structure` group's own commands (`saveCostCentre`, `saveUnit`, `saveJob`) and read back through
 * its queries for the preview's diff.
 *
 * - A Cost Centre is matched by code; a Job by code; a unit by its path from the root
 *   (`Grupo / Comercial / Vendas`), because units carry no code. A unit's parent is the path
 *   without its last segment: an existing unit, or a row earlier in the same file.
 * - A Legal Entity restriction names the entity by country and tax identifier (stored, or created by
 *   the Legal Entities sheet of the same run).
 * - New records start on the file's `valid_from` (units: `opened_on`), or on the run's cutover date;
 *   a changed record of before the run gets a Change from the cutover date.
 * - Undo closes a unit, deactivates a Job and ends a Cost Centre the day after it began (the
 *   structure keeps every record it ever had), with the version the commit left.
 *
 * None of these sheets holds personal data.
 */
import { catalogItems } from '../../../kernel/catalog';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import {
  type CellValue, type ExistingRecord, type RecordRef, type RowIssue, type RowPlan, type SheetColumn, type SheetContext, type SheetDefinition, classifyRow,
  commandStep, planRows,
} from '../../../kernel/import';
import { type LegalEntityView, listLegalEntities } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { closeUnit, deactivateJob, getJob, getUnit, listCostCentres, listJobs, saveCostCentre, saveJob, saveUnit } from '../structure';
import { structureToday } from '../structure/kinds';
import { codeKey, pathSegments as segmentsOf, unitPathKey as pathKey, unitsByPath } from './references';

export const COST_CENTRES_SHEET = 'org.cost_centres';
export const UNITS_SHEET = 'org.units';
export const JOBS_SHEET = 'org.jobs';
/** The Legal Entities sheet of the `structure` kernel module, which these sheets refer to. */
const LEGAL_ENTITIES_SHEET = 'structure.legal_entities';
const UNIT_TYPE_KIND = 'org.unit_type';

const KEY = 'huvela.org.import_sheets';

const column = (sheet: string, code: string, type: SheetColumn['type'], extra: Partial<SheetColumn> = {}): SheetColumn => ({
  code,
  type,
  dataClass: null,
  headerKey: `${KEY}.${sheet}.columns.${code}`,
  ...extra,
});

const ENTITY_COLUMNS = (sheet: string): SheetColumn[] => [
  column(sheet, 'legal_entity_country', 'text', { maxLength: 2 }),
  column(sheet, 'legal_entity_tax_id', 'text', { maxLength: 40 }),
];

const COST_CENTRE_COLUMNS: readonly SheetColumn[] = [
  column('cost_centres', 'code', 'text', { required: true, maxLength: 40 }),
  column('cost_centres', 'name', 'text', { required: true, maxLength: 200 }),
  column('cost_centres', 'parent_code', 'text', { maxLength: 40 }),
  ...ENTITY_COLUMNS('cost_centres'),
  column('cost_centres', 'valid_from', 'date'),
  column('cost_centres', 'valid_until', 'date'),
];

const UNIT_COLUMNS: readonly SheetColumn[] = [
  column('units', 'path', 'text', { required: true, maxLength: 1000 }),
  column('units', 'type_code', 'text', { required: true, maxLength: 40 }),
  column('units', 'default_cost_centre_code', 'text', { maxLength: 40 }),
  ...ENTITY_COLUMNS('units'),
  column('units', 'opened_on', 'date'),
];

const JOB_COLUMNS: readonly SheetColumn[] = [
  column('jobs', 'code', 'text', { required: true, maxLength: 40 }),
  column('jobs', 'title', 'text', { required: true, maxLength: 200 }),
  column('jobs', 'description', 'text', { maxLength: 2000 }),
  column('jobs', 'usable_as_function', 'boolean'),
  ...ENTITY_COLUMNS('jobs'),
  column('jobs', 'valid_from', 'date'),
];

const text = (value: CellValue | undefined): string | null => (value === null || value === undefined || value === '' ? null : String(value).trim());
const required = (value: CellValue | undefined): string => text(value) ?? '';
const dateOf = (value: CellValue | undefined): LocalDate | null => {
  const raw = text(value);
  return raw !== null && LocalDate.is(raw) ? raw : null;
};
const compact = (value: string | null): string => (value ?? '').replace(/[^0-9a-z]/gi, '').toUpperCase();
const fold = codeKey;

const rowIssue = (columnCode: string | null, code: string, params?: Readonly<Record<string, string | number>>): RowIssue =>
  ({ column: columnCode, code: `${KEY}.issues.${code}`, severity: 'error', ...(params ? { params } : {}) });

const refused = (columnCode: string | null, code: string, params?: Readonly<Record<string, string | number>>): RowPlan => ({ issues: [rowIssue(columnCode, code, params)] });

function invalid(code: string, field: string): HuvelaError {
  return new HuvelaError('invalid_input', { i18nKey: `${KEY}.issues.${code}`, details: { field: [field] }, message: `org import: ${code}` });
}

// ---------------------------------------------------------------------------------------------
// Legal Entity references

/** A Legal Entity as a row names it (both columns, or neither). */
interface EntityKey {
  readonly country: string;
  readonly taxId: string;
}

function entityKeyOf(values: Readonly<Record<string, CellValue>>): EntityKey | null | 'incomplete' {
  const country = text(values.legal_entity_country);
  const taxId = text(values.legal_entity_tax_id);
  if (country === null && taxId === null) return null;
  if (country === null || taxId === null) return 'incomplete';
  return { country: country.toUpperCase(), taxId };
}

const entityOf = (entities: readonly LegalEntityView[], key: EntityKey): LegalEntityView | undefined =>
  entities.find(item => item.country === key.country && compact(item.taxId) === compact(key.taxId));

/**
 * The Legal Entity a row restricts its record to: `null` for none, the id once it exists, `pending`
 * while the run's Legal Entities sheet will create it, or the issue that refuses the row.
 */
function entityReference(entities: readonly LegalEntityView[], values: Readonly<Record<string, CellValue>>, context: SheetContext): Id | null | 'pending' | RowIssue {
  const key = entityKeyOf(values);
  if (key === null) return null;
  if (key === 'incomplete') return rowIssue('legal_entity_tax_id', 'legal_entity_incomplete');
  const found = entityOf(entities, key);
  if (found) return found.id;
  const inRun = context.fromRun(LEGAL_ENTITIES_SHEET, { country: key.country, tax_id: key.taxId });
  if (inRun === null) return rowIssue('legal_entity_tax_id', 'legal_entity_unknown');
  return inRun === 'pending' ? 'pending' : inRun.id;
}

/** At commit: the Legal Entity a command input names, which must exist by now. */
async function entityAtCommit(ctx: OperationContext, key: EntityKey | null): Promise<Id | null> {
  if (key === null) return null;
  const found = entityOf(await listLegalEntities(ctx, { includeInactive: true }), key);
  if (!found) throw invalid('legal_entity_unknown', 'legalEntity');
  return found.id;
}

const isIssue = (value: unknown): value is RowIssue => typeof value === 'object' && value !== null && 'code' in value && 'severity' in value;

// ---------------------------------------------------------------------------------------------
// Cost Centres

interface CostCentreRowInput {
  readonly code: string;
  readonly name: string;
  readonly parentCode: string | null;
  readonly legalEntity: EntityKey | null;
  readonly activeFrom: LocalDate;
  readonly activeUntil: LocalDate | null;
  /** The record to change; absent for a creation. */
  readonly id?: Id;
}

function costCentreInput(values: Readonly<Record<string, CellValue>>, context: SheetContext): CostCentreRowInput {
  const key = entityKeyOf(values);
  return {
    code: required(values.code),
    name: required(values.name),
    parentCode: text(values.parent_code),
    legalEntity: key === 'incomplete' ? null : key,
    activeFrom: dateOf(values.valid_from) ?? context.cutoverDate,
    activeUntil: dateOf(values.valid_until),
  };
}

/** Saves one Cost Centre row, its parent and Legal Entity found by natural key at commit. */
export const importCostCentre = defineCommand('org.importCostCentre', async (ctx, input: CostCentreRowInput) => {
  const centres = await listCostCentres(ctx, { includeInactive: true });
  const parent = input.parentCode === null ? null : centres.find(item => fold(item.code) === fold(input.parentCode!));
  if (input.parentCode !== null && !parent) throw invalid('parent_unknown', 'parentCode');
  const legalEntityId = await entityAtCommit(ctx, input.legalEntity);
  const values = { code: input.code, name: input.name, parentId: parent?.id ?? null, legalEntityId, activeFrom: input.activeFrom, activeUntil: input.activeUntil };
  if (!input.id) return saveCostCentre(ctx, values);
  const current = centres.find(item => item.id === input.id);
  return saveCostCentre(ctx, { ...values, id: input.id }, { expectedVersion: current?.version });
});

/** Undoes an imported Cost Centre: ends it the day after it began. Send the version the commit left. */
export const revertImportedCostCentre = defineCommand('org.revertImportedCostCentre', async (ctx, input: { id: Id }) => {
  const [centre] = (await listCostCentres(ctx, { includeInactive: true })).filter(item => item.id === input.id);
  if (!centre) throw new HuvelaError('not_found', { params: { subject: 'org_cost_centre' } });
  ctx.expectVersion(centre.version);
  const until = latest(LocalDate.addDays(centre.activeFrom, 1), structureToday(ctx));
  return saveCostCentre(ctx, { id: centre.id, code: centre.code, name: centre.name, parentId: centre.parentId, legalEntityId: centre.legalEntityId, activeFrom: centre.activeFrom, activeUntil: until }, { expectedVersion: centre.version });
});

const latest = (a: LocalDate, b: LocalDate): LocalDate => (LocalDate.compare(a, b) >= 0 ? a : b);

const costCentreSheet: SheetDefinition = {
  code: COST_CENTRES_SHEET,
  module: 'org',
  labelKey: `${KEY}.cost_centres.label`,
  columns: COST_CENTRE_COLUMNS,
  matchKeys: ['code'],
  dependsOn: [LEGAL_ENTITIES_SHEET],
  async plan(ctx, rows, context) {
    const centres = await listCostCentres(ctx, { includeInactive: true, on: context.cutoverDate });
    const entities = await listLegalEntities(ctx, { includeInactive: true });
    const codesInFile = rows.map(row => fold(required(row.values.code)));
    const existing: ExistingRecord<RecordRef>[] = centres.map(centre => ({
      ref: { kind: 'org_cost_centre', id: centre.id, version: centre.version },
      values: {
        code: centre.code,
        name: centre.name,
        parent_code: centre.parentCode,
        valid_until: centre.activeUntil,
      },
    }));
    return planRows(rows, async (row): Promise<RowPlan> => {
      const entity = entityReference(entities, row.values, context);
      if (isIssue(entity)) return { issues: [entity] };
      const input = costCentreInput(row.values, context);
      if (input.parentCode !== null && !centres.some(item => fold(item.code) === fold(input.parentCode!))) {
        const at = codesInFile.indexOf(fold(input.parentCode));
        if (at === -1) return refused('parent_code', 'parent_unknown');
        if (at >= codesInFile.indexOf(fold(input.code))) return refused('parent_code', 'parent_later_in_file');
      }
      const subject = typeof entity === 'string' && entity !== 'pending' ? { legalEntityId: entity } : {};
      const outcome = classifyRow({ matchKeys: ['code'], columns: ['code', 'name', 'parent_code', 'valid_until'], values: row.values, existing });
      if (outcome.action === 'create') {
        return { action: 'create', subject, step: commandStep(importCostCentre, input, { created: view => ({ kind: 'org_cost_centre', id: view.id, version: view.version }) }) };
      }
      if (outcome.action === 'unchanged') return { action: 'unchanged', ref: outcome.existing.ref, subject };
      const { ref } = outcome.existing;
      return { action: 'update', ref, changes: outcome.changes, subject, step: commandStep(importCostCentre, { ...input, id: ref.id }) };
    });
  },
  undo(record) {
    return commandStep(revertImportedCostCentre, { id: record.id });
  },
};

// ---------------------------------------------------------------------------------------------
// Units

interface UnitRowInput {
  readonly segments: readonly string[];
  readonly typeCode: string;
  readonly defaultCostCentreCode: string | null;
  readonly legalEntity: EntityKey | null;
  readonly validFrom: LocalDate;
  readonly id?: Id;
}

/** Saves one unit row: its parent (by path) and default Cost Centre (by code) found at commit. */
export const importUnit = defineCommand('org.importUnit', async (ctx, input: UnitRowInput) => {
  const units = await unitsByPath(ctx, input.validFrom);
  const parentSegments = input.segments.slice(0, -1);
  const parent = parentSegments.length === 0 ? null : units.get(pathKey(parentSegments));
  if (parentSegments.length > 0 && !parent) throw invalid('parent_unknown', 'parentId');
  let defaultCostCentreId: Id | null = null;
  if (input.defaultCostCentreCode !== null) {
    const centre = (await listCostCentres(ctx, { includeInactive: true })).find(item => fold(item.code) === fold(input.defaultCostCentreCode!));
    if (!centre) throw invalid('cost_centre_unknown', 'defaultCostCentreId');
    defaultCostCentreId = centre.id;
  }
  const values = {
    name: input.segments[input.segments.length - 1] ?? '',
    parentId: parent?.id ?? null,
    typeCode: input.typeCode,
    defaultCostCentreId,
    legalEntityId: await entityAtCommit(ctx, input.legalEntity),
    validFrom: input.validFrom,
  };
  if (!input.id) return saveUnit(ctx, values);
  const current = [...units.values()].find(item => item.id === input.id);
  return saveUnit(ctx, { ...values, id: input.id, kind: 'change' }, { expectedVersion: current?.version });
});

/** Undoes an imported unit: closes it the day after it opened (or today). Send the version the commit left. */
export const revertImportedUnit = defineCommand('org.revertImportedUnit', async (ctx, input: { id: Id }) => {
  const unit = await getUnit(ctx, { id: input.id });
  ctx.expectVersion(unit.version);
  const on = latest(LocalDate.addDays(unit.openedOn, 1), structureToday(ctx));
  return closeUnit(ctx, { id: unit.id, on, reason: null }, { expectedVersion: unit.version });
});

const unitSheet: SheetDefinition = {
  code: UNITS_SHEET,
  module: 'org',
  labelKey: `${KEY}.units.label`,
  columns: UNIT_COLUMNS,
  matchKeys: ['path'],
  dependsOn: [LEGAL_ENTITIES_SHEET, COST_CENTRES_SHEET],
  async plan(ctx, rows, context) {
    const units = await unitsByPath(ctx, context.cutoverDate);
    const centres = await listCostCentres(ctx, { includeInactive: true });
    const entities = await listLegalEntities(ctx, { includeInactive: true });
    const types = new Set((await catalogItems(ctx, { kind: UNIT_TYPE_KIND, on: context.cutoverDate })).items.map(item => item.code));
    const pathsInFile = rows.map(row => pathKey(segmentsOf(required(row.values.path))));
    return planRows(rows, async (row): Promise<RowPlan> => {
      const segments = segmentsOf(required(row.values.path));
      if (segments.length === 0) return refused('path', 'path_empty');
      if (segments.some(part => part.length > 120)) return refused('path', 'path_segment_too_long', { max: 120 });
      const typeCode = required(row.values.type_code);
      if (!types.has(typeCode)) return refused('type_code', 'unit_type_unknown');
      const entity = entityReference(entities, row.values, context);
      if (isIssue(entity)) return { issues: [entity] };
      const centreCode = text(row.values.default_cost_centre_code);
      if (centreCode !== null && !centres.some(item => fold(item.code) === fold(centreCode))) {
        if (context.fromRun(COST_CENTRES_SHEET, { code: centreCode }) === null) return refused('default_cost_centre_code', 'cost_centre_unknown');
      }
      const parentSegments = segments.slice(0, -1);
      if (parentSegments.length > 0 && !units.has(pathKey(parentSegments))) {
        const at = pathsInFile.indexOf(pathKey(parentSegments));
        if (at === -1) return refused('path', 'parent_unknown');
        if (at >= pathsInFile.indexOf(pathKey(segments))) return refused('path', 'parent_later_in_file');
      }
      const key = entityKeyOf(row.values);
      const input: UnitRowInput = {
        segments,
        typeCode,
        defaultCostCentreCode: centreCode,
        legalEntity: key === 'incomplete' ? null : key,
        validFrom: dateOf(row.values.opened_on) ?? context.cutoverDate,
      };
      const subject = typeof entity === 'string' && entity !== 'pending' ? { legalEntityId: entity } : {};
      const found = units.get(pathKey(segments));
      if (!found) {
        return { action: 'create', subject, step: commandStep(importUnit, input, { created: detail => ({ kind: 'org_unit', id: detail.id, version: detail.version }) }) };
      }
      const ref: RecordRef = { kind: 'org_unit', id: found.id, version: found.version };
      const outcome = classifyRow({
        matchKeys: ['path'],
        columns: ['path', 'type_code', 'default_cost_centre_code'],
        values: { ...row.values, path: pathKey(segments) },
        existing: [{ ref, values: { path: pathKey(segments), type_code: found.typeCode, default_cost_centre_code: found.defaultCostCentreCode } }],
      });
      const entityChanged = key !== null && key !== 'incomplete' && typeof entity === 'string' && entity !== found.legalEntityId;
      if (outcome.action !== 'update' && !entityChanged) return { action: 'unchanged', ref, subject };
      const changes = [
        ...(outcome.action === 'update' ? outcome.changes : []),
        ...(entityChanged ? [{ column: 'legal_entity_tax_id', from: null, to: text(row.values.legal_entity_tax_id) }] : []),
      ];
      return { action: 'update', ref, changes, subject, step: commandStep(importUnit, { ...input, validFrom: context.cutoverDate, id: found.id }) };
    });
  },
  undo(record) {
    return commandStep(revertImportedUnit, { id: record.id });
  },
};

// ---------------------------------------------------------------------------------------------
// Jobs

interface JobRowInput {
  readonly code: string;
  readonly title: string;
  readonly description: string | null;
  readonly usableAsFunction?: boolean;
  readonly legalEntity: EntityKey | null;
  readonly validFrom: LocalDate;
  readonly id?: Id;
}

/** Saves one Job row, its Legal Entity found by natural key at commit. */
export const importJob = defineCommand('org.importJob', async (ctx, input: JobRowInput) => {
  const values = {
    code: input.code,
    title: input.title,
    description: input.description,
    ...(input.usableAsFunction !== undefined ? { usableAsFunction: input.usableAsFunction } : {}),
    legalEntityId: await entityAtCommit(ctx, input.legalEntity),
    validFrom: input.validFrom,
  };
  if (!input.id) return saveJob(ctx, values);
  const current = await getJob(ctx, { id: input.id });
  return saveJob(ctx, { ...values, id: input.id, kind: 'change' }, { expectedVersion: current.version });
});

/** Undoes an imported Job: deactivates it the day after its first version (or today). Send the version the commit left. */
export const revertImportedJob = defineCommand('org.revertImportedJob', async (ctx, input: { id: Id }) => {
  const job = await getJob(ctx, { id: input.id });
  ctx.expectVersion(job.version);
  const on = latest(LocalDate.addDays(job.knownFrom ?? structureToday(ctx), 1), structureToday(ctx));
  return deactivateJob(ctx, { id: job.id, on }, { expectedVersion: job.version });
});

const jobSheet: SheetDefinition = {
  code: JOBS_SHEET,
  module: 'org',
  labelKey: `${KEY}.jobs.label`,
  columns: JOB_COLUMNS,
  matchKeys: ['code'],
  dependsOn: [LEGAL_ENTITIES_SHEET],
  async plan(ctx, rows, context) {
    const jobs = await listJobs(ctx, { on: context.cutoverDate, includeInactive: true });
    const entities = await listLegalEntities(ctx, { includeInactive: true });
    const existing: ExistingRecord<RecordRef>[] = jobs.map(job => ({
      ref: { kind: 'org_job', id: job.id, version: job.version },
      values: { code: job.code, title: job.title, description: job.description, usable_as_function: job.usableAsFunction },
    }));
    return planRows(rows, async (row): Promise<RowPlan> => {
      const entity = entityReference(entities, row.values, context);
      if (isIssue(entity)) return { issues: [entity] };
      const key = entityKeyOf(row.values);
      const input: JobRowInput = {
        code: required(row.values.code),
        title: required(row.values.title),
        description: text(row.values.description),
        ...(typeof row.values.usable_as_function === 'boolean' ? { usableAsFunction: row.values.usable_as_function } : {}),
        legalEntity: key === 'incomplete' ? null : key,
        validFrom: dateOf(row.values.valid_from) ?? context.cutoverDate,
      };
      const subject = typeof entity === 'string' && entity !== 'pending' ? { legalEntityId: entity } : {};
      const outcome = classifyRow({ matchKeys: ['code'], columns: ['code', 'title', 'description', 'usable_as_function'], values: row.values, existing });
      if (outcome.action === 'create') {
        return { action: 'create', subject, step: commandStep(importJob, input, { created: detail => ({ kind: 'org_job', id: detail.id, version: detail.version }) }) };
      }
      if (outcome.action === 'unchanged') return { action: 'unchanged', ref: outcome.existing.ref, subject };
      const { ref } = outcome.existing;
      return { action: 'update', ref, changes: outcome.changes, subject, step: commandStep(importJob, { ...input, validFrom: context.cutoverDate, id: ref.id }) };
    });
  },
  undo(record) {
    return commandStep(revertImportedJob, { id: record.id });
  },
};

/** The group's sheets, in the order a template lists them. */
export const orgSheets: readonly SheetDefinition[] = [costCentreSheet, unitSheet, jobSheet];
