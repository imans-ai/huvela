/**
 * The import sheet `pay.base_pay` (ADR 0018): base pay rows of existing relationships, by Legal
 * Entity, Registration Number and effective date, written with the Import Run as origin. It records
 * what it finds: a value below a floor is still recorded (the floor leaves a finding on the run),
 * while a row that breaks the fact group's own rules (unit, currency, schedule) is refused with the
 * group's copy.
 *
 * - A row whose relationship has no base pay row starting on that date is a Change from the date
 *   (`create`); one whose row on that date holds other values is a Correction of that row
 *   (`update`); the same values are `unchanged`.
 * - Every step is the group's own command `importBasePay`. The sheet offers no undo: a Timeline
 *   row can only be cancelled while its date is ahead, so a wrong run is corrected by a later one.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type CellValue, type RowPlan, type SheetColumn, type SheetDefinition, type StagedRow, commandStep, planRows } from '../../../kernel/import';
import { type LegalEntityView, listLegalEntities } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { relationshipByNumber, relationshipKind } from '../../people';
import { PAY_UNITS } from './domain/base-pay';
import { type BasePayFact, readBasePay, validateBasePay, writeBasePay } from './fact-group';
import { paySchedule } from './schema';

export const BASE_PAY_SHEET = 'pay.base_pay';

const HEADER = 'huvela.pay.base.sheet.columns';

const COLUMNS: readonly SheetColumn[] = [
  { code: 'legal_entity_tax_id', type: 'text', dataClass: null, required: true, headerKey: `${HEADER}.legal_entity_tax_id`, maxLength: 40 },
  { code: 'registration_number', type: 'text', dataClass: 'employment', required: true, headerKey: `${HEADER}.registration_number`, maxLength: 40 },
  { code: 'effective_date', type: 'date', dataClass: 'compensation', required: true, headerKey: `${HEADER}.effective_date` },
  { code: 'amount', type: 'decimal', dataClass: 'compensation', headerKey: `${HEADER}.amount` },
  { code: 'pay_unit', type: 'option', dataClass: 'compensation', required: true, headerKey: `${HEADER}.pay_unit`, options: PAY_UNITS },
  { code: 'unit_description', type: 'text', dataClass: 'compensation', headerKey: `${HEADER}.unit_description`, maxLength: 200 },
  { code: 'pay_schedule', type: 'text', dataClass: null, headerKey: `${HEADER}.pay_schedule`, maxLength: 80 },
];

const MATCH_KEYS = ['legal_entity_tax_id', 'registration_number', 'effective_date'] as const;

const text = (value: CellValue | undefined): string => (value === null || value === undefined ? '' : String(value).trim());
const normalTaxId = (value: string) => value.replace(/[^0-9A-Za-z]/g, '').toUpperCase();

export interface ImportBasePayInput {
  readonly relationshipId: Id;
  readonly effectiveDate: LocalDate;
  readonly value: BasePayFact;
  /** `change`: a new row from the date; `correction`: replaces the row that starts on the date. */
  readonly kind: 'change' | 'correction';
  readonly origin: { readonly importRunId: Id };
}

/**
 * Writes one imported base pay row with the Import Run as origin. Run only by the import kernel's
 * commit, inside its transaction, after the run's validation and the commit Permission.
 */
export const importBasePay = defineCommand('pay.importBasePay', async (ctx: CommandContext, input: ImportBasePayInput): Promise<{ readonly rowId: Id; readonly relationshipId: Id }> => {
  const written = await writeBasePay(ctx, {
    relationshipId: input.relationshipId,
    value: input.value,
    from: input.effectiveDate,
    origin: input.origin,
    kind: input.kind,
    ...(input.kind === 'correction' ? { reason: 'import' } : {}),
  });
  await recordAuditEvent(ctx, {
    action: 'pay.base_pay.imported',
    subject: { kind: relationshipKind, id: input.relationshipId, employmentRelationshipId: input.relationshipId },
  });
  return { rowId: written.rowId, relationshipId: input.relationshipId };
});

async function scheduleByName(ctx: OperationContext, legalEntityId: Id, name: string): Promise<Id | null> {
  const [row] = await ctx.tx.select({ id: paySchedule.id }).from(paySchedule)
    .where(and(eq(paySchedule.organizationId, ctx.organization.id), eq(paySchedule.legalEntityId, legalEntityId), eq(paySchedule.name, name)))
    .limit(1);
  return row?.id ?? null;
}

const same = (a: BasePayFact, b: BasePayFact) => a.amount === b.amount && a.payUnit === b.payUnit && a.unitDescription === b.unitDescription && a.payScheduleId === b.payScheduleId;

async function planRow(ctx: OperationContext, row: StagedRow, entities: readonly LegalEntityView[], origin: { importRunId: Id }): Promise<RowPlan> {
  const taxId = normalTaxId(text(row.values.legal_entity_tax_id));
  const entity = entities.find(candidate => normalTaxId(candidate.taxId) === taxId);
  if (!entity) return { issues: [{ column: 'legal_entity_tax_id', code: 'huvela.pay.base.sheet.issues.legal_entity_unknown', severity: 'error' }] };
  const numbered = await relationshipByNumber(ctx, { legalEntityId: entity.id, registrationNumber: text(row.values.registration_number), reader: 'organization' });
  const found = numbered ? { relationshipId: numbered.id, personId: numbered.personId } : null;
  if (!found) return { issues: [{ column: 'registration_number', code: 'huvela.pay.base.sheet.issues.relationship_unknown', severity: 'error' }] };
  const effectiveDate = LocalDate.parse(text(row.values.effective_date));
  const scheduleName = text(row.values.pay_schedule);
  const payScheduleId = scheduleName ? await scheduleByName(ctx, entity.id, scheduleName) : null;
  if (scheduleName && !payScheduleId) return { issues: [{ column: 'pay_schedule', code: 'huvela.pay.base.errors.pay_schedule_unknown', severity: 'error' }] };
  const reading = (await readBasePay(ctx, { relationshipIds: [found.relationshipId], date: effectiveDate })).get(found.relationshipId);
  const existing = reading?.state === 'known' && reading.from === effectiveDate ? reading : null;
  const amount = text(row.values.amount);
  const { value, issues } = await validateBasePay(ctx, {
    before: null,
    proposed: { amount: amount || null, payUnit: text(row.values.pay_unit), unitDescription: text(row.values.unit_description) || null, payScheduleId },
    context: { relationshipId: found.relationshipId, legalEntityId: entity.id, country: entity.country, effectiveDate },
  });
  const blocking = issues.filter(issue => issue.labelKey !== 'huvela.pay.base.errors.below_floor');
  if (blocking.length > 0) {
    return { issues: blocking.map(issue => ({ column: issue.field[0] === 'payUnit' ? 'pay_unit' : issue.field[0] === 'unitDescription' ? 'unit_description' : issue.field[0] === 'payScheduleId' ? 'pay_schedule' : 'amount', code: issue.labelKey, severity: 'error' as const })) };
  }
  const subject = { personId: found.personId, legalEntityId: entity.id };
  const ref = { kind: relationshipKind, id: found.relationshipId };
  if (existing) {
    const before: BasePayFact = existing.value;
    const resolved = { ...value, payScheduleId: value.payScheduleId ?? before.payScheduleId };
    if (same(before, resolved)) return { action: 'unchanged', ref, subject };
    const changes = (['amount', 'payUnit', 'unitDescription'] as const)
      .filter(field => before[field] !== resolved[field])
      .map(field => ({ column: field === 'payUnit' ? 'pay_unit' : field === 'unitDescription' ? 'unit_description' : 'amount', from: before[field], to: resolved[field] }));
    return { action: 'update', ref, changes, subject, step: commandStep(importBasePay, { relationshipId: found.relationshipId, effectiveDate, value: resolved, kind: 'correction', origin }) };
  }
  return {
    action: 'create',
    subject,
    step: commandStep(importBasePay, { relationshipId: found.relationshipId, effectiveDate, value, kind: 'change', origin }, {
      created: result => ({ kind: 'pay.base_pay', id: result.rowId, version: 1 }),
    }),
  };
}

/** The sheet, registered from the group's composition file. */
export const basePaySheet: SheetDefinition = {
  code: BASE_PAY_SHEET,
  module: 'pay',
  labelKey: 'huvela.pay.base.sheet.label',
  columns: COLUMNS,
  matchKeys: MATCH_KEYS,
  modes: ['initial_load', 'changes'],
  async plan(ctx, rows, context) {
    const entities = await listLegalEntities(ctx, { includeInactive: true });
    return planRows(rows, row => planRow(ctx, row, entities, context.origin));
  },
};
