/**
 * Opening balances (ADR 0018): the sheet `time-off.opening_balances` registered with the import
 * kernel, and the commands it plans with.
 *
 * One row is what a worker holds of one Absence Type under a customer policy at the cutover: the
 * relationship, by the Legal Entity (country and tax identifier) and its Registration Number (the
 * people area's `relationshipByNumber`), the type's code, the quantity in the type's unit, and
 * optionally the earning period, the deadline and the expiry. A row becomes an `opening` lot keyed
 * by the Import Run with one `opening` entry. Before the cutover the balance of such a worker is
 * `unknown` (the balance read says so), never zero.
 *
 * The import jobs run with no Host Permission (the import kernel checked `huvela.import.commit` on
 * the run and the plan reads the whole Organization), so the row's command asks for no Permission
 * of its own. Undo closes the lot with a reversal of the opening entry, with the version the commit
 * left, so a lot something already drew on refuses it.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import {
  type CellValue, type RowIssue, type RowPlan, type SheetColumn, type SheetContext, type SheetDefinition, type StagedRow, commandStep, planRows,
} from '../../../kernel/import';
import { listLegalEntities } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { relationshipByNumber } from '../../people';
import { typeByCode, typeFacts } from './absence-core';
import { Quantity } from './domain/quantity';
import type { Unit } from './domain/units';
import { notFound, refuse } from './errors';
import { lotKind } from './kinds';
import { anchorsOf, appendEntry, lockLots, lotsWithEntries, upsertLot } from './lots';
import { timeOffEntitlementLot, timeOffLedgerEntry } from './schema';

export const OPENING_BALANCES_SHEET = 'time-off.opening_balances';
const KEY = 'huvela.time_off_entitlements.import';

const column = (code: string, type: SheetColumn['type'], extra: Partial<SheetColumn> = {}): SheetColumn => ({
  code,
  type,
  dataClass: null,
  headerKey: `${KEY}.columns.${code}`,
  ...extra,
});

const COLUMNS: readonly SheetColumn[] = [
  column('legal_entity_country', 'text', { required: true, maxLength: 2 }),
  column('legal_entity_tax_id', 'text', { required: true, maxLength: 40 }),
  column('registration_number', 'text', { required: true, maxLength: 40, dataClass: 'employment' }),
  column('absence_type_code', 'text', { required: true, maxLength: 80 }),
  column('quantity', 'decimal', { required: true, dataClass: 'time' }),
  column('earned_from', 'date', { dataClass: 'time' }),
  column('earned_to', 'date', { dataClass: 'time' }),
  column('use_by', 'date', { dataClass: 'time' }),
  column('expires_on', 'date', { dataClass: 'time' }),
];

const text = (value: CellValue | undefined): string | null => (value === null || value === undefined || value === '' ? null : String(value).trim());
const dateOf = (value: CellValue | undefined): LocalDate | null => {
  const raw = text(value);
  return raw !== null && LocalDate.is(raw) ? raw : null;
};
const compact = (value: string | null): string => (value ?? '').replace(/[^0-9a-z]/gi, '').toUpperCase();
const issue = (columnCode: string | null, code: string, params?: Readonly<Record<string, string | number>>): RowIssue =>
  ({ column: columnCode, code: `${KEY}.issues.${code}`, severity: 'error', ...(params ? { params } : {}) });

export interface OpeningBalanceInput {
  readonly relationshipId: Id;
  readonly absenceTypeCode: string;
  readonly quantity: string;
  readonly earnFrom: LocalDate;
  readonly earnTo: LocalDate;
  readonly useBy: LocalDate | null;
  readonly expiresOn: LocalDate | null;
  readonly importRunId: Id;
}

/** Records what a worker held of a type at the cutover, as an `opening` lot of the Import Run. */
export const recordOpeningBalance = defineCommand('time-off.recordOpeningBalance', async (ctx, input: OpeningBalanceInput): Promise<{ readonly lotId: Id; readonly version: number }> => {
  const relationship = await anchorsOf(ctx, input.relationshipId);
  if (!Quantity.is(input.quantity)) throw refuse('invalid_input', 'quantity_invalid', ['quantity']);
  const quantity = Quantity.parse(input.quantity);
  if (LocalDate.compare(input.earnFrom, input.earnTo) > 0) throw refuse('invalid_input', 'earning_period', ['earnTo']);
  const unit = await unitOfType(ctx, input.absenceTypeCode, relationship.legalEntityId, input.earnTo);
  await lockLots(ctx, relationship.id);
  const { lot } = await upsertLot(ctx, {
    relationship,
    absenceTypeCode: input.absenceTypeCode,
    key: `opening:${input.importRunId}`,
    source: 'opening',
    earnFrom: input.earnFrom,
    earnTo: input.earnTo,
    availableFrom: input.earnFrom,
    useBy: input.useBy,
    expiresOn: input.expiresOn,
    unit,
    state: 'vested',
    importRunId: input.importRunId,
    basis: { lines: [{ key: 'huvela.time_off_entitlements.basis.opening' }] },
  });
  const entry = await appendEntry(ctx, { lot, kind: 'opening', quantity, effectiveOn: input.earnFrom, importRunId: input.importRunId, idempotencyKey: `opening:${lot.id}` });
  await recordAuditEvent(ctx, {
    action: 'time-off.lot.opened',
    subject: { kind: lotKind, id: lot.id, personId: lot.personId, legalEntityId: lot.legalEntityId, employmentRelationshipId: lot.relationshipId },
    changes: [
      { table: timeOffEntitlementLot, id: lot.id, fields: [timeOffEntitlementLot.earnFrom, timeOffEntitlementLot.earnTo, timeOffEntitlementLot.expiresOn] },
      ...(entry ? [{ table: timeOffLedgerEntry, id: entry.id, fields: [timeOffLedgerEntry.kind, timeOffLedgerEntry.quantity] }] : []),
    ],
  });
  return { lotId: lot.id, version: lot.version };
});

async function unitOfType(ctx: OperationContext, code: string, legalEntityId: Id, on: LocalDate): Promise<Unit> {
  const type = await typeFacts(ctx, { code, legalEntityId, on });
  if (!type) throw refuse('invalid_input', 'unknown_type', ['absenceTypeCode']);
  return type.unit;
}

/** Undoes an opening lot of a run: reverses its opening entry and closes it, refused once anything else drew on it. */
export const removeOpeningBalance = defineCommand('time-off.removeOpeningBalance', async (ctx, input: { lotId: Id; reason: string }): Promise<void> => {
  const [lot] = await ctx.tx.select().from(timeOffEntitlementLot)
    .where(and(eq(timeOffEntitlementLot.organizationId, ctx.organization.id), eq(timeOffEntitlementLot.id, input.lotId)))
    .for('update');
  if (!lot || lot.source !== 'opening') throw notFound('time_off_entitlement_lot');
  ctx.expectVersion(lot.version);
  const { entries } = await lotsWithEntries(ctx, { relationshipId: lot.relationshipId, absenceTypeCodes: [lot.absenceTypeCode] });
  const own = entries.filter(entry => entry.lotId === lot.id);
  if (own.some(entry => entry.kind !== 'opening')) throw refuse('domain_rule_violated', 'opening_in_use');
  for (const entry of own) {
    await appendEntry(ctx, { lot, kind: 'reversal', quantity: Quantity.negate(entry.quantity), effectiveOn: entry.effectiveOn, reversesEntryId: entry.id, reason: input.reason, idempotencyKey: `reversal:${entry.id}` });
  }
  await ctx.tx.update(timeOffEntitlementLot).set({ state: 'closed', stateReason: 'huvela.time_off_entitlements.reasons.import_undone', version: lot.version + 1 })
    .where(and(eq(timeOffEntitlementLot.organizationId, ctx.organization.id), eq(timeOffEntitlementLot.id, lot.id)));
  await recordAuditEvent(ctx, {
    action: 'time-off.lot.closed',
    subject: { kind: lotKind, id: lot.id, personId: lot.personId, legalEntityId: lot.legalEntityId, employmentRelationshipId: lot.relationshipId },
    reason: input.reason,
    changes: [{ table: timeOffEntitlementLot, id: lot.id, fields: [timeOffEntitlementLot.state] }],
  });
});

/** The relationship a row names, in force on the cutover date, or the issue that refuses it. */
async function relationshipOfRow(ctx: OperationContext, values: Readonly<Record<string, CellValue>>, cutover: LocalDate): Promise<{ relationshipId: Id; personId: Id; legalEntityId: Id } | RowIssue> {
  const entities = await listLegalEntities(ctx, { includeInactive: true });
  const country = (text(values.legal_entity_country) ?? '').toUpperCase();
  const entity = entities.find(item => item.country === country && compact(item.taxId) === compact(text(values.legal_entity_tax_id)));
  if (!entity) return issue('legal_entity_tax_id', 'legal_entity_unknown');
  const relationship = await relationshipByNumber(ctx, { legalEntityId: entity.id, registrationNumber: text(values.registration_number) ?? '', reader: 'organization' });
  if (!relationship) return issue('registration_number', 'relationship_unknown');
  const inForce = LocalDate.compare(relationship.start, cutover) <= 0 && (relationship.end === null || LocalDate.compare(cutover, relationship.end) <= 0);
  if (!inForce) return issue('registration_number', 'relationship_not_in_force', { cutover });
  return { relationshipId: relationship.id, personId: relationship.personId, legalEntityId: entity.id };
}

const isIssue = (value: unknown): value is RowIssue => typeof value === 'object' && value !== null && 'severity' in value;

async function planRow(ctx: OperationContext, row: StagedRow, context: SheetContext): Promise<RowPlan> {
  const found = await relationshipOfRow(ctx, row.values, context.cutoverDate);
  if (isIssue(found)) return { issues: [found] };
  const code = text(row.values.absence_type_code) ?? '';
  const type = await typeByCode(ctx, { code, legalEntityId: found.legalEntityId, on: context.cutoverDate });
  if (!type) return { issues: [issue('absence_type_code', 'type_unknown', { code })] };
  if (type.entitlementSource.kind !== 'policy') return { issues: [issue('absence_type_code', 'type_not_policy', { code })] };
  const quantity = text(row.values.quantity);
  if (quantity === null || !Quantity.is(quantity)) return { issues: [issue('quantity', 'quantity_invalid')] };
  const earnTo = dateOf(row.values.earned_to) ?? context.cutoverDate;
  const earnFrom = dateOf(row.values.earned_from) ?? LocalDate.addDays(LocalDate.addYears(earnTo, -1), 1);
  if (LocalDate.compare(earnFrom, earnTo) > 0) return { issues: [issue('earned_to', 'earning_period')] };
  const input: OpeningBalanceInput = {
    relationshipId: found.relationshipId,
    absenceTypeCode: type.code,
    quantity,
    earnFrom,
    earnTo,
    useBy: dateOf(row.values.use_by),
    expiresOn: dateOf(row.values.expires_on),
    importRunId: context.runId,
  };
  return {
    action: 'create',
    step: commandStep(recordOpeningBalance, input, { created: result => ({ kind: lotKind, id: result.lotId, version: result.version }) }),
    subject: { personId: found.personId, legalEntityId: found.legalEntityId },
  };
}

export const openingBalancesSheet: SheetDefinition = {
  code: OPENING_BALANCES_SHEET,
  module: 'time-off',
  labelKey: `${KEY}.sheet`,
  columns: COLUMNS,
  matchKeys: ['legal_entity_country', 'legal_entity_tax_id', 'registration_number', 'absence_type_code'],
  async plan(ctx, rows, context) {
    return planRows(rows, row => planRow(ctx, row, context));
  },
  undo(record) {
    return commandStep(removeOpeningBalance, { lotId: record.id, reason: 'huvela.time_off_entitlements.reasons.import_undone' }, { options: { expectedVersion: record.version ?? 1 } });
  },
};
