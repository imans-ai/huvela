/**
 * The opening state of a statutory vacation regime (ADR 0018): for a relationship whose history
 * Huvela does not hold, the period the replay starts from (its sequence and first day), what was
 * taken and sold in it, and its unjustified absences; and a row for an older period still inside
 * its concession window. Recorded by HR or by the Import Run of the sheet
 * `time-off.vacation_opening`. With a Brazilian row missing, no lot is invented and no zero
 * assumed: the regime answers `needs_review` and the balance shows "unknown".
 *
 * - `recordVacationOpening` (`huvela.time_off.manage`): one row, checked by the Country Pack. The
 *   earliest row of a regime becomes the anchor the replay starts from (an `opening` marker lot the
 *   entitlements group's replay reads as `RegimeInput.anchor`); the regimes are replayed; then each
 *   row's days taken, days sold and the band's reduction for its unjustified absences are posted on
 *   its period's lot (`consumption`, `cash_out`, `adjustment`), only the difference each time.
 * - `vacationAnchor(ctx, { relationshipId, regimeCode })`: the anchor and the rows, for the reads.
 * - `vacationOpeningSheet`: the import sheet, registered from the composition file.
 */
import { and, asc, eq, getTableColumns } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import {
  type CellValue, type RowIssue, type RowPlan, type SheetDefinition, type StagedRow, classifyRow, commandStep, planRows,
} from '../../../kernel/import';
import { listLegalEntities } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { relationshipByNumber } from '../../people';
import { MANAGE, authorizeAbout, readAnchored } from '../entitlements/access';
import { notFound, refuse } from './errors';
import { type RelationshipFacts, regimeTypeCode, relationshipFacts, todayFor, vacationRulesFor } from './facts';
import { actorId, openingKind } from './kinds';
import { closeBeforeAnchor, placeOpeningAnchor, postOpening, reconcileRegimes } from './links';
import type { VacationRules } from './ports';
import { timeOffVacationOpening } from './schema';
import { scheduleRiskAlerts } from './work';

type OpeningRowRecord = typeof timeOffVacationOpening.$inferSelect;

export interface VacationOpeningInput {
  readonly relationshipId: Id;
  readonly regimeCode: string;
  readonly sequence: number;
  readonly earnFrom: LocalDate;
  readonly daysTaken: number;
  readonly daysSold: number;
  readonly unjustifiedAbsences: number;
  /** The Import Run the row came from (`{ importRunId }`), when it did. */
  readonly origin?: { readonly importRunId: Id } | null;
  readonly id?: Id;
}

export interface VacationOpeningView {
  readonly id: Id;
  readonly regimeCode: string;
  readonly sequence: number;
  readonly earnFrom: LocalDate;
  readonly daysTaken: number;
  readonly daysSold: number;
  readonly unjustifiedAbsences: number;
  readonly importRunId: Id | null;
  readonly version: number;
}

const viewOf = (row: OpeningRowRecord): VacationOpeningView => ({
  id: row.id,
  regimeCode: row.regimeCode,
  sequence: row.sequence,
  earnFrom: row.earnFrom,
  daysTaken: row.daysTaken,
  daysSold: row.daysSold,
  unjustifiedAbsences: row.unjustifiedAbsences,
  importRunId: row.importRunId,
  version: row.version,
});

/** Records (or replaces) one opening row and replays the relationship's regimes. */
export const recordVacationOpening = defineCommand('time-off.recordVacationOpening', async (ctx, input: VacationOpeningInput): Promise<VacationOpeningView> => {
  const relationship = await relationshipFacts(ctx, input.relationshipId, input.earnFrom);
  await authorizeAbout(ctx, { capability: MANAGE, relationship });
  return writeOpening(ctx, relationship, input);
});

/**
 * The same row from the sheet's Import Run. Run only by the import kernel's commit, inside its
 * transaction, after the run's validation and the commit Permission (its context holds no
 * Permission of its own). Not exported from the area.
 */
export const importVacationOpening = defineCommand('time-off.importVacationOpening', async (ctx, input: VacationOpeningInput & { readonly origin: { readonly importRunId: Id } }): Promise<VacationOpeningView> => {
  const relationship = await relationshipFacts(ctx, input.relationshipId, input.earnFrom);
  return writeOpening(ctx, relationship, input);
});

/**
 * The demo's opening row, whose loader holds no Grant: the same write, with the loader's authority.
 * For `server/areas/time-off/pack-br/demo.ts` only.
 */
export async function seedVacationOpening(ctx: CommandContext, input: VacationOpeningInput): Promise<VacationOpeningView> {
  return writeOpening(ctx, await relationshipFacts(ctx, input.relationshipId, input.earnFrom), input);
}

async function writeOpening(ctx: CommandContext, relationship: RelationshipFacts, input: VacationOpeningInput): Promise<VacationOpeningView> {
  const today = await todayFor(ctx, relationship.legalEntityId);
  const rules = await vacationRulesFor(ctx, relationship.legalEntityId, today);
  if (!rules || !rules.regimes.includes(input.regimeCode)) throw refuse('domain_rule_violated', 'regime_unsupported', ['regimeCode']);
  const issues = rules.checkOpening({
    regimeCode: input.regimeCode,
    relationshipStart: relationship.start,
    sequence: input.sequence,
    earnFrom: input.earnFrom,
    daysTaken: input.daysTaken,
    daysSold: input.daysSold,
    unjustifiedAbsences: input.unjustifiedAbsences,
    cutoverDate: today,
  });
  const first = issues[0];
  if (first) throw refuse('invalid_input', 'opening_row', first.column ? [first.column] : null, { code: first.code });

  const [existing] = await ctx.tx.select().from(timeOffVacationOpening)
    .where(and(
      eq(timeOffVacationOpening.organizationId, ctx.organization.id),
      eq(timeOffVacationOpening.relationshipId, relationship.id),
      eq(timeOffVacationOpening.regimeCode, input.regimeCode),
      eq(timeOffVacationOpening.sequence, input.sequence),
    ))
    .for('update');
  const values = {
    earnFrom: input.earnFrom,
    daysTaken: input.daysTaken,
    daysSold: input.daysSold,
    unjustifiedAbsences: input.unjustifiedAbsences,
    importRunId: input.origin?.importRunId ?? null,
    recordedBy: actorId(ctx),
  };
  let row: OpeningRowRecord;
  if (existing) {
    ctx.expectVersion(existing.version);
    [row] = await ctx.tx.update(timeOffVacationOpening).set({ ...values, version: existing.version + 1 })
      .where(and(eq(timeOffVacationOpening.organizationId, ctx.organization.id), eq(timeOffVacationOpening.id, existing.id)))
      .returning() as [OpeningRowRecord];
  }
  else {
    [row] = await ctx.tx.insert(timeOffVacationOpening).values({
      organizationId: ctx.organization.id,
      id: input.id ?? newId(),
      relationshipId: relationship.id,
      personId: relationship.personId,
      legalEntityId: relationship.legalEntityId,
      regimeCode: input.regimeCode,
      sequence: input.sequence,
      ...values,
    }).returning() as [OpeningRowRecord];
  }
  await recordAuditEvent(ctx, {
    action: existing ? 'time-off.vacation_opening.changed' : 'time-off.vacation_opening.recorded',
    subject: { kind: openingKind, id: row.id, legalEntityId: row.legalEntityId, personId: row.personId, employmentRelationshipId: row.relationshipId },
    changes: [{
      table: timeOffVacationOpening,
      id: row.id,
      fields: [timeOffVacationOpening.sequence, timeOffVacationOpening.earnFrom, timeOffVacationOpening.daysTaken, timeOffVacationOpening.daysSold, timeOffVacationOpening.unjustifiedAbsences],
    }],
  });
  await syncOpening(ctx, { relationshipId: relationship.id, legalEntityId: relationship.legalEntityId, regimeCode: input.regimeCode, rules, today, removed: null });
  await scheduleRiskAlerts(ctx, { relationshipId: relationship.id, personId: relationship.personId, legalEntityId: relationship.legalEntityId });
  return viewOf(row);
}

/** Removes an opening row recorded by mistake (and the undo of an Import Run). */
export const removeVacationOpening = defineCommand('time-off.removeVacationOpening', async (ctx, input: { id: Id }): Promise<void> => {
  const [row] = await ctx.tx.select().from(timeOffVacationOpening)
    .where(and(eq(timeOffVacationOpening.organizationId, ctx.organization.id), eq(timeOffVacationOpening.id, input.id)))
    .for('update');
  if (!row) throw notFound('time_off_vacation_opening');
  ctx.expectVersion(row.version);
  await authorizeAbout(ctx, { capability: MANAGE, relationship: { id: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId } });
  await ctx.tx.delete(timeOffVacationOpening).where(and(eq(timeOffVacationOpening.organizationId, ctx.organization.id), eq(timeOffVacationOpening.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'time-off.vacation_opening.removed',
    subject: { kind: openingKind, id: row.id, legalEntityId: row.legalEntityId, personId: row.personId, employmentRelationshipId: row.relationshipId },
  });
  const today = await todayFor(ctx, row.legalEntityId);
  const rules = await vacationRulesFor(ctx, row.legalEntityId, today);
  if (rules) await syncOpening(ctx, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, regimeCode: row.regimeCode, rules, today, removed: row });
});

/**
 * Brings the lots in line with a regime's opening rows: the anchor the replay starts from, the
 * replay itself, then each row's figures on its period's lot. A removed row takes back what it
 * posted, before the replay moves its lot.
 */
async function syncOpening(ctx: CommandContext, input: {
  relationshipId: Id;
  legalEntityId: Id;
  regimeCode: string;
  rules: VacationRules;
  today: LocalDate;
  removed: OpeningRowRecord | null;
}): Promise<void> {
  const rows = (await openingRows(ctx, input.relationshipId)).filter(row => row.regimeCode === input.regimeCode);
  if (input.removed) {
    await postOpening(ctx, { relationshipId: input.relationshipId, rowId: input.removed.id, regimeCode: input.regimeCode, sequence: input.removed.sequence, figures: null, on: input.today });
  }
  const first = rows[0];
  const absenceTypeCode = await regimeTypeCode(ctx, { legalEntityId: input.legalEntityId, regimeCode: input.regimeCode, on: input.today });
  await placeOpeningAnchor(ctx, {
    relationshipId: input.relationshipId,
    regimeCode: input.regimeCode,
    absenceTypeCode,
    anchor: first ? { sequence: first.sequence, earnFrom: first.earnFrom, importRunId: first.importRunId } : null,
  });
  await reconcileRegimes(ctx, input.relationshipId, input.today);
  if (first) await closeBeforeAnchor(ctx, { relationshipId: input.relationshipId, regimeCode: input.regimeCode, sequence: first.sequence });
  for (const row of rows) {
    await postOpening(ctx, {
      relationshipId: input.relationshipId,
      rowId: row.id,
      regimeCode: input.regimeCode,
      sequence: row.sequence,
      figures: {
        taken: row.daysTaken,
        sold: row.daysSold,
        reduction: input.rules.openingReduction({ regimeCode: input.regimeCode, unjustifiedAbsences: row.unjustifiedAbsences, on: row.earnFrom }),
        importRunId: row.importRunId,
      },
      on: input.today,
    });
  }
}

async function openingRows(ctx: OperationContext, relationshipId: Id): Promise<OpeningRowRecord[]> {
  return ctx.tx.select().from(timeOffVacationOpening)
    .where(and(eq(timeOffVacationOpening.organizationId, ctx.organization.id), eq(timeOffVacationOpening.relationshipId, relationshipId)))
    .orderBy(asc(timeOffVacationOpening.sequence));
}

/** The opening rows of a relationship, HR's (under `huvela.time_off.view`, through a Grant). */
export const vacationOpening = defineQuery('time-off.vacationOpening', async (ctx, input: { relationshipId: Id }): Promise<readonly VacationOpeningView[]> => {
  const rows = await readAnchored<OpeningRowRecord>(ctx, {
    lens: 'hr',
    subjectKind: openingKind,
    table: timeOffVacationOpening,
    query: (where, select) => ctx.tx.select({ ...getTableColumns(timeOffVacationOpening), ...select }).from(timeOffVacationOpening)
      .where(and(eq(timeOffVacationOpening.organizationId, ctx.organization.id), eq(timeOffVacationOpening.relationshipId, input.relationshipId), where))
      .orderBy(asc(timeOffVacationOpening.sequence)),
  });
  return rows.filter(row => row.accessHidden.length === 0).map(row => viewOf(row as unknown as OpeningRowRecord));
});

/**
 * The anchor the regime replays from: the earliest opening row of the regime, and every row's
 * figures for the entitlements group to post as `opening` entries. `null` when Huvela holds the
 * relationship's history from its start.
 */
export async function vacationAnchor(ctx: OperationContext, input: { relationshipId: Id; regimeCode: string }): Promise<{
  readonly sequence: number;
  readonly earnFrom: LocalDate;
  readonly rows: readonly { readonly sequence: number; readonly daysTaken: number; readonly daysSold: number; readonly unjustifiedAbsences: number; readonly importRunId: Id | null }[];
} | null> {
  const rows = (await openingRows(ctx, input.relationshipId)).filter(row => row.regimeCode === input.regimeCode);
  const first = rows[0];
  if (!first) return null;
  return {
    sequence: first.sequence,
    earnFrom: first.earnFrom,
    rows: rows.map(row => ({ sequence: row.sequence, daysTaken: row.daysTaken, daysSold: row.daysSold, unjustifiedAbsences: row.unjustifiedAbsences, importRunId: row.importRunId })),
  };
}

// ---------------------------------------------------------------------------------------------
// The import sheet

const HEADER = 'huvela.time_off_programming.import.columns';
const ISSUE = 'huvela.time_off_programming.import.issues';

const text = (values: Readonly<Record<string, CellValue>>, code: string) => (typeof values[code] === 'string' ? (values[code] as string).trim() : '');
const integer = (values: Readonly<Record<string, CellValue>>, code: string) => (typeof values[code] === 'number' ? values[code] as number : 0);
const compact = (value: string) => value.replace(/[^0-9A-Za-z]/g, '').toUpperCase();

async function planRow(ctx: OperationContext, row: StagedRow, context: Parameters<SheetDefinition['plan']>[2]): Promise<RowPlan> {
  const issue = (column: string | null, code: string, params?: Record<string, string | number>): RowPlan => ({ issues: [{ column, code, severity: 'error', ...(params ? { params } : {}) } satisfies RowIssue] });
  const values = row.values;
  const country = text(values, 'legal_entity_country').toUpperCase();
  const taxId = compact(text(values, 'legal_entity_tax_id'));
  const entity = (await listLegalEntities(ctx, { includeInactive: true })).find(item => item.country === country && compact(item.taxId) === taxId);
  if (!entity) return issue('legal_entity_tax_id', `${ISSUE}.legal_entity_unknown`);
  const relationship = await relationshipByNumber(ctx, { legalEntityId: entity.id, registrationNumber: text(values, 'registration_number'), reader: 'organization' });
  if (!relationship) return issue('registration_number', `${ISSUE}.relationship_unknown`);
  const rules = await vacationRulesFor(ctx, entity.id, context.cutoverDate);
  const regimeCode = text(values, 'regime');
  if (!rules || !rules.regimes.includes(regimeCode)) return issue('regime', `${ISSUE}.regime_unsupported`);
  const earnFrom = values.earn_from;
  if (typeof earnFrom !== 'string') return issue('earn_from', 'required');
  const input: VacationOpeningInput & { readonly origin: { readonly importRunId: Id } } = {
    relationshipId: relationship.id,
    regimeCode,
    sequence: integer(values, 'sequence'),
    earnFrom: LocalDate.parse(earnFrom),
    daysTaken: integer(values, 'days_taken'),
    daysSold: integer(values, 'days_sold'),
    unjustifiedAbsences: integer(values, 'unjustified_absences'),
    origin: context.origin,
  };
  const problems = rules.checkOpening({
    regimeCode,
    relationshipStart: relationship.start,
    sequence: input.sequence,
    earnFrom: input.earnFrom,
    daysTaken: input.daysTaken,
    daysSold: input.daysSold,
    unjustifiedAbsences: input.unjustifiedAbsences,
    cutoverDate: context.cutoverDate,
  });
  if (problems.length > 0) return { issues: problems.map(problem => ({ column: problem.column, code: problem.code, severity: 'error', ...(problem.params ? { params: problem.params } : {}) })) };
  const subject = { personId: relationship.personId, legalEntityId: entity.id };
  const existing = (await openingRows(ctx, relationship.id)).find(item => item.regimeCode === regimeCode && item.sequence === input.sequence);
  if (!existing) return { action: 'create', step: commandStep(importVacationOpening, input, { created: view => ({ kind: openingKind, id: view.id, version: view.version }) }), subject };
  const ref = { kind: openingKind, id: existing.id, version: existing.version };
  const classification = classifyRow({
    matchKeys: ['sequence'],
    columns: ['earn_from', 'days_taken', 'days_sold', 'unjustified_absences'],
    values: { sequence: input.sequence, earn_from: input.earnFrom, days_taken: input.daysTaken, days_sold: input.daysSold, unjustified_absences: input.unjustifiedAbsences },
    existing: [{ ref, values: { sequence: existing.sequence, earn_from: existing.earnFrom, days_taken: existing.daysTaken, days_sold: existing.daysSold, unjustified_absences: existing.unjustifiedAbsences } }],
  });
  if (classification.action === 'unchanged') return { action: 'unchanged', ref, subject };
  const changes = classification.action === 'update' ? classification.changes : [];
  return { action: 'update', ref, changes, step: commandStep(importVacationOpening, input, { options: { expectedVersion: existing.version } }), subject };
}

/** `time-off.vacation_opening`: the opening state of a statutory vacation regime, per period. */
export const vacationOpeningSheet: SheetDefinition = {
  code: 'time-off.vacation_opening',
  module: 'time-off',
  labelKey: 'huvela.time_off_programming.import.sheet',
  columns: [
    { code: 'legal_entity_country', type: 'text', dataClass: null, required: true, headerKey: `${HEADER}.legal_entity_country`, maxLength: 2 },
    { code: 'legal_entity_tax_id', type: 'text', dataClass: null, required: true, headerKey: `${HEADER}.legal_entity_tax_id`, maxLength: 40 },
    { code: 'registration_number', type: 'text', dataClass: 'employment', required: true, headerKey: `${HEADER}.registration_number`, maxLength: 40 },
    { code: 'regime', type: 'text', dataClass: null, required: true, headerKey: `${HEADER}.regime`, maxLength: 40 },
    { code: 'sequence', type: 'integer', dataClass: 'time', required: true, headerKey: `${HEADER}.sequence` },
    { code: 'earn_from', type: 'date', dataClass: 'time', required: true, headerKey: `${HEADER}.earn_from` },
    { code: 'days_taken', type: 'integer', dataClass: 'time', headerKey: `${HEADER}.days_taken` },
    { code: 'days_sold', type: 'integer', dataClass: 'time', headerKey: `${HEADER}.days_sold` },
    { code: 'unjustified_absences', type: 'integer', dataClass: 'time', headerKey: `${HEADER}.unjustified_absences` },
  ],
  matchKeys: ['legal_entity_country', 'legal_entity_tax_id', 'registration_number', 'regime', 'sequence'],
  dependsOn: ['people.relationships'],
  modes: ['initial_load', 'changes'],
  async plan(ctx, rows, context) {
    return planRows(rows, row => planRow(ctx, row, context));
  },
  undo(record) {
    return commandStep(removeVacationOpening, { id: record.id });
  },
};
