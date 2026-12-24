/**
 * The second pass (ADR 0018): managers and Unit Heads, once every relationship of the run exists.
 *
 * - `people.managers`: one row per relationship, its Reporting Line (`unit_head`, or `explicit` with
 *   the manager's relationship by Legal Entity and Registration Number), written through the
 *   `reporting_line` fact group with the Import Run as origin, from the cutover date or the row's
 *   "since" date. The group decides what a valid manager is; the `management` group decides cycles.
 * - `people.unit_heads`: one row per unit, its head's relationship, recorded as an open-ended head
 *   appointment of the `management` group from the cutover date or the row's "since" date; a unit
 *   whose headship is already taken then is refused.
 * - After each write the `management` group rebuilds its projection, so `managerOf` answers for
 *   the imported people at once. Managers are told only of changes from today on, so a past
 *   cutover tells nobody.
 *
 * Reverting a run cancels the head appointments it recorded and leaves the lines written as
 * history of the relationships the revert cancels; that undo only checks that the relationship was
 * not touched since.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { type CellValue, type RecordRef, type RowIssue, type RowPlan, type SheetColumn, type SheetContext, type SheetDefinition, commandStep, planRows } from '../../../kernel/import';
import { listLegalEntities } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { REPORTING_MODES, orgReferences, unitPathKey } from '../../org';
import { appointmentHolds, appointmentsAbout, insertAppointment } from '../management/appointments';
import { appointmentKind } from '../management/kinds';
import { peopleManagementAppointment } from '../management/schema';
import { resolveTraits } from '../relationships/core/domain/traits';
import { relationshipKind } from '../relationships/core/kinds';
import { type FactGroupContext, factGroup } from '../relationships/core/ports';
import { type RelationshipRow, findRelationship } from '../relationships/core/rows';
import { peopleRelationship } from '../relationships/core/schema';
import { type EntityKey, KEY, SHEETS, column, compact, dateOf, entityKeyOf, entityOf, issueOf, refusal, refused, required, subjectOf, text } from './cells';
import { followManagement } from './opening-state';

const REPORTING_LINE = 'reporting_line';
const DIRECTORY = { dataClass: 'directory' as const };

const MANAGER_COLUMNS: readonly SheetColumn[] = [
  column('managers', 'legal_entity_country', 'text', { required: true, maxLength: 2 }),
  column('managers', 'legal_entity_tax_id', 'text', { required: true, maxLength: 40 }),
  column('managers', 'registration_number', 'text', { required: true, maxLength: 40, dataClass: 'employment' }),
  column('managers', 'reporting_mode', 'option', { required: true, options: REPORTING_MODES, ...DIRECTORY }),
  column('managers', 'manager_legal_entity_country', 'text', { maxLength: 2 }),
  column('managers', 'manager_legal_entity_tax_id', 'text', { maxLength: 40 }),
  column('managers', 'manager_registration_number', 'text', { maxLength: 40, ...DIRECTORY }),
  column('managers', 'since', 'date'),
];

const HEAD_COLUMNS: readonly SheetColumn[] = [
  column('unit_heads', 'unit_path', 'text', { required: true, maxLength: 1000 }),
  column('unit_heads', 'legal_entity_country', 'text', { required: true, maxLength: 2 }),
  column('unit_heads', 'legal_entity_tax_id', 'text', { required: true, maxLength: 40 }),
  column('unit_heads', 'registration_number', 'text', { required: true, maxLength: 40, ...DIRECTORY }),
  column('unit_heads', 'since', 'date'),
];

/** A relationship as a row names it: Legal Entity and Registration Number. */
interface RelationshipKey {
  readonly legalEntity: EntityKey;
  readonly registrationNumber: string;
}

/** The relationship a key names among those stored, or `null`. */
async function relationshipOf(ctx: OperationContext, key: RelationshipKey): Promise<RelationshipRow | null> {
  const entity = entityOf(await listLegalEntities(ctx, { includeInactive: true }), key.legalEntity);
  if (!entity) return null;
  const rows = await ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.legalEntityId, entity.id)));
  return rows.find(row => row.recordState !== 'cancelled' && row.registrationNumber !== null && compact(row.registrationNumber) === compact(key.registrationNumber)) ?? null;
}

/** The stored relationship, `pending` while the run's relationships sheet will create it, or `null`. */
async function relationshipOrPending(ctx: OperationContext, key: RelationshipKey, fromRun: SheetContext['fromRun'] | null): Promise<RelationshipRow | 'pending' | null> {
  const stored = await relationshipOf(ctx, key);
  if (stored) return stored;
  const inRun = fromRun?.(SHEETS.relationships, { legal_entity_country: key.legalEntity.country, legal_entity_tax_id: key.legalEntity.taxId, registration_number: key.registrationNumber }) ?? null;
  return inRun === null ? null : 'pending';
}

const later = (a: LocalDate, b: LocalDate): LocalDate => (LocalDate.compare(a, b) >= 0 ? a : b);

// ---------------------------------------------------------------------------------------------
// Reporting lines

interface ManagerRowInput {
  readonly relationship: RelationshipKey;
  readonly mode: string;
  readonly manager: RelationshipKey | null;
  readonly since: LocalDate | null;
  readonly cutover: LocalDate;
  readonly origin: { readonly importRunId: Id };
}

function managerInput(values: Readonly<Record<string, CellValue>>, context: SheetContext): ManagerRowInput {
  const legalEntity = entityKeyOf(values) as EntityKey;
  const managerEntity = entityKeyOf(values, 'manager_legal_entity');
  const managerNumber = text(values.manager_registration_number);
  return {
    relationship: { legalEntity, registrationNumber: required(values.registration_number) },
    mode: required(values.reporting_mode),
    manager: managerNumber === null ? null : { legalEntity: managerEntity !== null && managerEntity !== 'incomplete' ? managerEntity : legalEntity, registrationNumber: managerNumber },
    since: dateOf(values.since),
    cutover: context.cutoverDate,
    origin: context.origin,
  };
}

/** What a reporting-line row writes once both relationships exist, validated by the group; or its issues. */
async function lineOf(ctx: OperationContext, input: ManagerRowInput, row: RelationshipRow, managerId: Id | null): Promise<{ value: unknown; from: LocalDate; before: unknown } | { issues: RowIssue[] }> {
  const group = factGroup(REPORTING_LINE);
  if (!group) return { issues: [issueOf('reporting_mode', 'group_not_registered', { group: REPORTING_LINE })] };
  const from = input.since ?? later(row.startDate, input.cutover);
  if (LocalDate.compare(from, row.startDate) < 0) return { issues: [issueOf('since', 'since_before_admission')] };
  const current = (await group.read(ctx, { relationshipIds: [row.id], date: from })).get(row.id);
  const before = current?.state === 'known' ? current.value : null;
  const entities = await listLegalEntities(ctx, { includeInactive: true });
  const entity = entities.find(item => item.id === row.legalEntityId);
  const context: FactGroupContext = {
    relationshipId: row.id,
    personId: row.personId,
    legalEntityId: row.legalEntityId,
    country: entity?.country ?? '',
    kind: row.kind,
    traits: resolveTraits(row.kind),
    movementType: 'hire',
    effectiveDate: from,
    reason: null,
  };
  const result = await group.validate(ctx, { before, proposed: { mode: input.mode, managerRelationshipId: managerId }, context });
  if (result.issues.length > 0) {
    return { issues: result.issues.map(found => ({ column: 'manager_registration_number', code: found.labelKey, severity: 'error' as const, ...(found.params ? { params: found.params } : {}) })) };
  }
  return { value: result.value, from, before };
}

/** Writes an imported relationship's Reporting Line with the Import Run as origin. */
export const importReportingLine = defineCommand('people.importReportingLine', async (ctx, input: ManagerRowInput) => {
  const row = await relationshipOf(ctx, input.relationship);
  if (!row) throw refusal(issueOf('registration_number', 'relationship_unknown'));
  const manager = input.manager ? await relationshipOf(ctx, input.manager) : null;
  if (input.manager && !manager) throw refusal(issueOf('manager_registration_number', 'manager_unknown'));
  const line = await lineOf(ctx, input, row, manager?.id ?? null);
  if ('issues' in line) throw refusal(line.issues[0]!);
  await factGroup(REPORTING_LINE)!.apply(ctx, { relationshipId: row.id, value: line.value, effectiveDate: line.from, origin: input.origin });
  await followManagement(ctx, line.from, { kind: relationshipKind, id: row.id });
  return { id: row.id, version: row.version };
});

/** For a revert: checks the relationship was not touched since; the line stays as its history. Send the version the commit left. */
export const revertImportedReportingLine = defineCommand('people.revertImportedReportingLine', async (ctx, input: { id: Id }) => {
  const row = await findRelationship(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  await recordAuditEvent(ctx, {
    action: 'people.reporting_line.import_reverted',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
    reason: 'import_reverted',
  });
  return { id: row.id, version: row.version };
});

async function planManager(ctx: OperationContext, values: Readonly<Record<string, CellValue>>, context: SheetContext): Promise<RowPlan> {
  const input = managerInput(values, context);
  if (input.mode === 'explicit' && input.manager === null) return refused('manager_registration_number', 'manager_required');
  if (input.mode === 'unit_head' && input.manager !== null) return refused('manager_registration_number', 'manager_with_unit_head');
  const row = await relationshipOrPending(ctx, input.relationship, context.fromRun);
  if (row === null) return refused('registration_number', 'relationship_unknown');
  const manager = input.manager ? await relationshipOrPending(ctx, input.manager, context.fromRun) : null;
  if (input.manager && manager === null) return refused('manager_registration_number', 'manager_unknown');
  const created = { created: (result: { id: Id; version: number }) => ({ kind: 'employment_relationship', id: result.id, version: result.version }) };
  if (row === 'pending' || manager === 'pending') return { action: 'create', subject: {}, step: commandStep(importReportingLine, input, created) };
  const line = await lineOf(ctx, input, row, manager?.id ?? null);
  if ('issues' in line) return { issues: line.issues };
  const subject = subjectOf(row.personId, row.legalEntityId);
  const ref: RecordRef = { kind: 'employment_relationship', id: row.id, version: row.version };
  if (line.before === null) return { action: 'create', subject, step: commandStep(importReportingLine, input, created) };
  const changes = factGroup(REPORTING_LINE)!.preview(line.before, line.value)
    .map(entry => ({ column: entry.field === 'managerRelationshipId' ? 'manager_registration_number' : entry.field === 'mode' ? 'reporting_mode' : entry.field, from: cellOf(entry.before), to: cellOf(entry.after) }));
  if (changes.length === 0) return { action: 'unchanged', ref, subject };
  return { action: 'update', ref, changes, subject, step: commandStep(importReportingLine, input) };
}

const cellOf = (value: unknown): CellValue => (value === null || value === undefined ? null : typeof value === 'string' ? value : JSON.stringify(value));

export const managersSheet: SheetDefinition = {
  code: SHEETS.managers,
  module: 'people',
  labelKey: `${KEY}.managers.label`,
  columns: MANAGER_COLUMNS,
  matchKeys: ['legal_entity_country', 'legal_entity_tax_id', 'registration_number'],
  dependsOn: [SHEETS.relationships],
  async plan(ctx, rows, context) {
    return planRows(rows, row => planManager(ctx, row.values, context));
  },
  undo(record) {
    return commandStep(revertImportedReportingLine, { id: record.id });
  },
};

// ---------------------------------------------------------------------------------------------
// Unit Heads

interface HeadRowInput {
  readonly unitPath: string;
  readonly relationship: RelationshipKey;
  readonly since: LocalDate | null;
  readonly cutover: LocalDate;
  readonly origin: { readonly importRunId: Id };
}

/** The head appointment of a unit that holds on a date, if any. */
async function headshipOn(ctx: OperationContext, unitId: Id, on: LocalDate) {
  return (await appointmentsAbout(ctx, { unitIds: [unitId] })).find(item => item.role === 'head' && item.unitId === unitId && appointmentHolds(item, on)) ?? null;
}

/** Appoints an imported unit's head, open-ended from the row's date, as a `management` appointment. */
export const importUnitHead = defineCommand('people.importUnitHead', async (ctx, input: HeadRowInput) => {
  const row = await relationshipOf(ctx, input.relationship);
  if (!row) throw refusal(issueOf('registration_number', 'relationship_unknown'));
  const from = input.since ?? later(row.startDate, input.cutover);
  const unitId = (await orgReferences(ctx, { on: from })).units[unitPathKey(input.unitPath)];
  if (!unitId) throw refusal(issueOf('unit_path', 'unit_unknown'));
  if (await headshipOn(ctx, unitId, from)) throw refusal(issueOf('unit_path', 'headship_taken'));
  const id = newId();
  await insertAppointment(ctx, { id, role: 'head', unitId, coveredRelationshipId: null, relationshipId: row.id, from, until: null });
  await followManagement(ctx, from, { kind: appointmentKind, id }, [unitId]);
  return { id, version: 1 };
});

/** Undoes an imported head appointment: it is cancelled. Send the version the commit left. */
export const revertImportedUnitHead = defineCommand('people.revertImportedUnitHead', async (ctx, input: { id: Id }) => {
  const [row] = await ctx.tx.select().from(peopleManagementAppointment)
    .where(and(eq(peopleManagementAppointment.organizationId, ctx.organization.id), eq(peopleManagementAppointment.id, input.id)))
    .for('update');
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'management_appointment' } });
  ctx.expectVersion(row.version);
  await ctx.tx.update(peopleManagementAppointment).set({ cancelledAt: ctx.clock.now(), endReason: 'import_reverted', version: row.version + 1 })
    .where(and(eq(peopleManagementAppointment.organizationId, ctx.organization.id), eq(peopleManagementAppointment.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'people.management_appointment.cancelled',
    subject: { kind: appointmentKind, id: row.id, employmentRelationshipId: row.relationshipId },
    reason: 'import_reverted',
    changes: [{ table: peopleManagementAppointment, id: row.id, fields: [peopleManagementAppointment.cancelledAt] }],
  });
  await followManagement(ctx, row.fromDate, { kind: appointmentKind, id: row.id }, row.unitId ? [row.unitId] : []);
  return { id: row.id, version: row.version + 1 };
});

async function planHead(ctx: OperationContext, values: Readonly<Record<string, CellValue>>, context: SheetContext): Promise<RowPlan> {
  const input: HeadRowInput = {
    unitPath: required(values.unit_path),
    relationship: { legalEntity: entityKeyOf(values) as EntityKey, registrationNumber: required(values.registration_number) },
    since: dateOf(values.since),
    cutover: context.cutoverDate,
    origin: context.origin,
  };
  const row = await relationshipOrPending(ctx, input.relationship, context.fromRun);
  if (row === null) return refused('registration_number', 'relationship_unknown');
  const from = input.since ?? (row === 'pending' ? input.cutover : later(row.startDate, input.cutover));
  const unitId = (await orgReferences(ctx, { on: from })).units[unitPathKey(input.unitPath)];
  if (!unitId && context.fromRun(SHEETS.units, { path: input.unitPath }) === null) return refused('unit_path', 'unit_unknown');
  const created = { created: (result: { id: Id; version: number }) => ({ kind: 'management_appointment', id: result.id, version: result.version }) };
  if (row === 'pending' || !unitId) return { action: 'create', subject: {}, step: commandStep(importUnitHead, input, created) };
  const subject = subjectOf(row.personId, row.legalEntityId);
  const held = await headshipOn(ctx, unitId, from);
  if (held?.relationshipId === row.id) return { action: 'unchanged', ref: { kind: 'management_appointment', id: held.id, version: held.version }, subject };
  if (held) return refused('unit_path', 'headship_taken');
  return { action: 'create', subject, step: commandStep(importUnitHead, input, created) };
}

export const unitHeadsSheet: SheetDefinition = {
  code: SHEETS.unitHeads,
  module: 'people',
  labelKey: `${KEY}.unit_heads.label`,
  columns: HEAD_COLUMNS,
  matchKeys: ['unit_path'],
  dependsOn: [SHEETS.relationships, SHEETS.units],
  async plan(ctx, rows, context) {
    return planRows(rows, row => planHead(ctx, row.values, context));
  },
  undo(record) {
    return commandStep(revertImportedUnitHead, { id: record.id });
  },
};
