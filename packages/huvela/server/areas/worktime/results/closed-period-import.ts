import { and, eq, gte, lte, ne } from 'drizzle-orm';
import { relationshipByNumber } from '../../people';
import { authorize } from '../../../kernel/access';
import { bumpDataVersion } from '../../../kernel/analytics';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, defineSubjectKind, newId } from '../../../kernel/ids';
import { type RowPlan, type RowSubject, type SheetDefinition, type StagedRow, commandStep, planRows } from '../../../kernel/import';
import { listLegalEntities } from '../../../kernel/structure';
import { LocalDate, today } from '../../../kernel/time';
import { worktimeTimeSheet } from '../closing/schema';
import { worktimeImportedPeriodResult as imported } from './schema';

export const CLOSED_PERIOD_SOURCE = 'worktime.closed_period_results';
export const CLOSED_PERIOD_IMPORT_KIND = defineSubjectKind('worktime_imported_period_result');
const CAPABILITY = 'huvela.time.close';
const COPY = 'huvela.worktime.analytics.import';
const quantities = [
  'scheduled_seconds', 'worked_seconds', 'deficit_seconds', 'late_seconds',
  'overtime_band_1', 'overtime_band_2', 'overtime_rest_day', 'overtime_holiday',
] as const;

type ImportKey = { legal_entity_country: string; legal_entity_tax_id: string; registration_number: string; month: LocalDate };
interface ImportResultInput {
  readonly key: ImportKey;
  readonly cutoverDate: LocalDate;
  readonly runId: Id;
  readonly values: Readonly<Record<string, number>>;
}

const fail = (issue: string) => new HuvelaError('domain_rule_violated', { i18nKey: `${COPY}.issues.${issue}` });
const compact = (value: string) => value.replace(/[^0-9A-Za-z]/g, '').toUpperCase();

async function inspect(ctx: OperationContext, input: ImportResultInput) {
  const { month, legal_entity_country, legal_entity_tax_id, registration_number } = input.key;
  const end = LocalDate.endOfMonth(month);
  if (LocalDate.startOfMonth(month) !== month || end >= input.cutoverDate) throw fail('before_cutover');
  const entity = (await listLegalEntities(ctx, { includeInactive: true })).find(row => row.country === legal_entity_country && compact(row.taxId) === legal_entity_tax_id);
  if (!entity) throw fail('unknown_relationship');
  // A cutover cannot make a month that has not finished into a closed Period Result.
  if (end >= today(ctx.clock, entity.timeZone)) throw fail('before_cutover');
  const worker = await relationshipByNumber(ctx, { legalEntityId: entity.id, registrationNumber: registration_number, reader: { capability: CAPABILITY } });
  if (!worker || worker.start > end || (worker.end !== null && worker.end < month)) throw fail('unknown_relationship');
  const subject = { relationshipId: worker.id, personId: worker.personId, legalEntityId: entity.id };
  await authorize(ctx, { capability: CAPABILITY, subject, classes: ['time'] });
  const [live] = await ctx.tx.select({ id: worktimeTimeSheet.id }).from(worktimeTimeSheet).where(and(
    eq(worktimeTimeSheet.organizationId, ctx.organization.id), eq(worktimeTimeSheet.relationshipId, worker.id),
    eq(worktimeTimeSheet.isCurrent, true), ne(worktimeTimeSheet.state, 'discarded'),
    lte(worktimeTimeSheet.startsOn, end), gte(worktimeTimeSheet.endsOn, month),
  )).limit(1);
  if (live) throw fail('native_sheet');
  const [existing] = await ctx.tx.select().from(imported).where(and(
    eq(imported.organizationId, ctx.organization.id), eq(imported.relationshipId, worker.id), eq(imported.month, month),
  ));
  if (existing && quantities.some(code => existing.quantities[code] !== input.values[code])) throw fail('already_imported');
  return { subject, existing };
}

const recordImportedPeriod = defineCommand('worktime.recordImportedPeriod', async (ctx, input: ImportResultInput) => {
  const { subject, existing } = await inspect(ctx, input);
  if (existing) throw fail('already_imported');
  const id = newId();
  const [inserted] = await ctx.tx.insert(imported).values({ ...subject, id, organizationId: ctx.organization.id, month: input.key.month, quantities: input.values, importRunId: input.runId })
    .onConflictDoNothing({ target: [imported.organizationId, imported.relationshipId, imported.month] }).returning({ version: imported.version });
  if (!inserted) throw fail('already_imported');
  await bumpDataVersion(ctx, { sources: [CLOSED_PERIOD_SOURCE] });
  await recordAuditEvent(ctx, { action: 'worktime.imported_period_result.created', subject: { kind: CLOSED_PERIOD_IMPORT_KIND, id, ...subject, employmentRelationshipId: subject.relationshipId }, changes: [{ table: imported, id, fields: [imported.quantities, imported.importRunId] }] });
  return { id, version: inserted.version };
});

const removeImportedPeriod = defineCommand('worktime.removeImportedPeriod', async (ctx, input: { id: Id; runId: Id }) => {
  const owned = and(eq(imported.organizationId, ctx.organization.id), eq(imported.id, input.id), eq(imported.importRunId, input.runId));
  const [row] = await ctx.tx.select().from(imported).where(owned).for('update');
  if (!row) throw new HuvelaError('not_found');
  ctx.expectVersion(row.version);
  const subject = { relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId };
  await authorize(ctx, { capability: CAPABILITY, subject, classes: ['time'] });
  await ctx.tx.delete(imported).where(owned);
  await bumpDataVersion(ctx, { sources: [CLOSED_PERIOD_SOURCE] });
  await recordAuditEvent(ctx, { action: 'worktime.imported_period_result.removed', subject: { kind: CLOSED_PERIOD_IMPORT_KIND, id: row.id, ...subject, employmentRelationshipId: subject.relationshipId }, changes: [{ table: imported, id: row.id, fields: [imported.quantities, imported.importRunId] }] });
});

const rowText = (row: StagedRow, code: string) => String(row.values[code] ?? '').trim();

export const closedPeriodResultsSheet: SheetDefinition = {
  code: 'worktime.closed-period-results',
  module: 'worktime',
  labelKey: `${COPY}.label`,
  columns: [
    { code: 'legal_entity_country', type: 'text', required: true, dataClass: null, maxLength: 2, headerKey: `${COPY}.legal_entity_country` },
    { code: 'legal_entity_tax_id', type: 'text', required: true, dataClass: null, maxLength: 40, headerKey: `${COPY}.legal_entity_tax_id` },
    { code: 'registration_number', type: 'text', required: true, dataClass: 'employment', maxLength: 40, headerKey: `${COPY}.registration_number` },
    { code: 'month', type: 'date', required: true, dataClass: 'time', headerKey: `${COPY}.month` },
    ...quantities.map(code => ({ code, type: 'integer' as const, required: code === 'scheduled_seconds' || code === 'worked_seconds', dataClass: 'time' as const, headerKey: `huvela.worktime.analytics.${code}.label` })),
  ],
  matchKeys: ['legal_entity_country', 'legal_entity_tax_id', 'registration_number', 'month'],
  dependsOn: ['people.relationships'],
  modes: ['initial_load', 'changes'],
  jobPermissions: [CAPABILITY],
  async plan(ctx, rows, run) {
    const seen = new Set<string>();
    return planRows(rows, async (row): Promise<RowPlan> => {
      const key = {
        legal_entity_country: rowText(row, 'legal_entity_country').toUpperCase(),
        legal_entity_tax_id: compact(rowText(row, 'legal_entity_tax_id')),
        registration_number: rowText(row, 'registration_number'),
        month: LocalDate.parse(rowText(row, 'month')),
      };
      const values: Record<string, number> = {};
      for (const code of quantities) {
        const value = row.values[code] ?? 0;
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 31 * 86400) {
          return { issues: [{ column: code, code: `${COPY}.issues.seconds`, severity: 'error' }] };
        }
        values[code] = value;
      }
      const input = { key, cutoverDate: run.cutoverDate, runId: run.runId, values };
      const { subject, existing } = await inspect(ctx, input);
      const identity = `${subject.relationshipId}:${key.month}`;
      if (seen.has(identity)) throw fail('duplicate');
      seen.add(identity);
      const anchor: RowSubject = subject;
      if (existing) return { action: 'unchanged', subject: anchor, ref: { kind: CLOSED_PERIOD_IMPORT_KIND, id: existing.id, version: existing.version } };
      return { action: 'create', subject: anchor, step: commandStep(recordImportedPeriod, input, { created: result => ({ ...result, kind: CLOSED_PERIOD_IMPORT_KIND }) }) };
    });
  },
  undo(record, run) {
    return commandStep(removeImportedPeriod, { id: record.id, runId: run.runId });
  },
};
