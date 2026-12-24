/**
 * The payroll hand-off: what payroll pulls, what it accepts, and the CSV for an external payroll.
 *
 * - `handoff(ctx, { legalEntityId, timePeriodId, revision? })`: one revision (the latest by default)
 *   with its Time Quantities. `handoffById(ctx, { handoffId })` is the same by id.
 * - `handoffDiff(ctx, { from, to })`: what changed between two revisions of one period.
 * - `acceptHandoff(ctx, { handoffId, note? })`: payroll records that it took a revision; once per
 *   revision, kept apart from the immutable revision.
 * - `handoffs(ctx, { legalEntityId? })`: the revisions, newest first, with their acceptance.
 * - `saveExportProfile(ctx, { legalEntityId, name, mappings })`, `exportProfile(ctx, { legalEntityId })`.
 * - `exportHandoff(ctx, { handoffId })`: the versioned CSV, labelled as not a statutory file.
 *   Producing it is logged and never counts as acceptance.
 *
 * Everything here is under `huvela.time.export`: the Host Permission, and for the quantities (which
 * are about people) a Grant through the access kernel. A quantity outside the reader's population is
 * left out and counted in `withheld`, so a reader never takes a partial revision for a whole one.
 * The class is `time`: durations and rates, never money.
 */
import { type SQL, and, asc, desc, eq, inArray } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { type Instant, LocalDate } from '../../../kernel/time';
import { factsMany } from '../../people';
import { worktimeTimeSheet } from '../closing/schema';
import { actorId, cleanText, sha256Hex } from '../treatment/shared';
import { toCsv } from './domain/csv';
import { type DiffRow, type QuantityOrigin, type QuantityUnit, diff } from './domain/quantities';
import { EXPORT_CAPABILITY, exportProfileKind, handoffKind } from './kinds';
import {
  DAY_KINDS, type Dimensions, type ProfileMapping, worktimeExportProfile, worktimeHandoff, worktimeHandoffAcceptance, worktimeHandoffExport,
  worktimeTimeQuantity,
} from './schema';
import { refuse } from './shared';

type HandoffRow = typeof worktimeHandoff.$inferSelect;
type QuantityRow = typeof worktimeTimeQuantity.$inferSelect;

export interface TimeQuantityView {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly sheetId: Id;
  readonly sheetVersion: number;
  readonly competence: string;
  readonly originCompetence: string | null;
  readonly originDay: LocalDate | null;
  readonly kind: string;
  readonly unit: QuantityUnit;
  readonly value: number;
  readonly dimensions: Dimensions;
  readonly premium: { readonly rate: string } | null;
  readonly origin: QuantityOrigin;
  readonly sourceResultIds: readonly string[];
}

export interface HandoffView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly periodId: Id;
  readonly competence: string;
  /** The Pay Period it feeds, opaque, or `null`. */
  readonly payPeriodRef: string | null;
  readonly revision: number;
  readonly sheetIds: readonly Id[];
  /** Whether it carries a termination's final sheet. */
  readonly final: boolean;
  readonly finalSheets: number;
  readonly issuedAt: Instant;
  readonly accepted: { readonly at: Instant; readonly by: string; readonly note: string | null } | null;
  /** Sheets of this revision reopened since: a later revision will replace them. */
  readonly reopenedSheets: number;
}

export interface HandoffDetail extends HandoffView {
  readonly quantities: readonly TimeQuantityView[];
  /** Quantities outside the reader's population, left out. */
  readonly withheld: number;
}

function requireExport(ctx: OperationContext): void {
  if (!ctx.can(EXPORT_CAPABILITY)) throw refuse('no_access', 'export_required');
}

const quantityView = (row: QuantityRow): TimeQuantityView => ({
  relationshipId: row.relationshipId,
  personId: row.personId,
  sheetId: row.sheetId,
  sheetVersion: row.sheetVersion,
  competence: row.competence,
  originCompetence: row.originCompetence,
  originDay: row.originDay,
  kind: row.kind,
  unit: row.unit,
  value: row.value,
  dimensions: row.dimensions,
  premium: row.premiumRate ? { rate: row.premiumRate } : null,
  origin: row.origin,
  sourceResultIds: row.sourceResultIds,
});

async function views(ctx: OperationContext, rows: readonly HandoffRow[]): Promise<HandoffView[]> {
  if (rows.length === 0) return [];
  const accepted = await ctx.tx.select().from(worktimeHandoffAcceptance)
    .where(and(eq(worktimeHandoffAcceptance.organizationId, ctx.organization.id), inArray(worktimeHandoffAcceptance.handoffId, rows.map(row => row.id))));
  const sheetIds = [...new Set(rows.flatMap(row => row.sheetIds))];
  const superseded = sheetIds.length === 0
    ? new Set<string>()
    : new Set((await ctx.tx.select({ id: worktimeTimeSheet.id }).from(worktimeTimeSheet).where(and(
        eq(worktimeTimeSheet.organizationId, ctx.organization.id),
        inArray(worktimeTimeSheet.id, sheetIds as Id[]),
        eq(worktimeTimeSheet.state, 'superseded'),
      ))).map(row => row.id));
  return rows.map((row) => {
    const acceptance = accepted.find(item => item.handoffId === row.id);
    return {
      id: row.id,
      legalEntityId: row.legalEntityId,
      periodId: row.periodId,
      competence: row.competence,
      payPeriodRef: row.payPeriodRef,
      revision: row.revision,
      sheetIds: row.sheetIds as Id[],
      final: row.finalSheets > 0,
      finalSheets: row.finalSheets,
      issuedAt: row.issuedAt,
      accepted: acceptance ? { at: acceptance.acceptedAt, by: acceptance.acceptedBy, note: acceptance.note } : null,
      reopenedSheets: row.sheetIds.filter(id => superseded.has(id)).length,
    };
  });
}

/** Coverage is measured on the included sheets, including sheets that issued no quantities. */
async function visibleSheetIds(ctx: OperationContext, sheetIds: readonly string[]): Promise<Set<string>> {
  if (sheetIds.length === 0) return new Set();
  const table = worktimeTimeSheet;
  const rows = await readWithAccess(ctx, {
    capability: EXPORT_CAPABILITY,
    subjectKind: handoffKind,
    subject: { person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId },
    tables: table,
    query: ({ where, select }) => ctx.tx.select({ id: table.id, workerResponse: table.workerResponse, ...select }).from(table)
      .where(and(eq(table.organizationId, ctx.organization.id), inArray(table.id, sheetIds as Id[]), where)),
  });
  return new Set(rows.filter(row => !row.accessHidden.includes('workerResponse')).map(row => row.id));
}

/** The quantities of a revision the reader may see, and how many were left out. */
async function quantitiesOf(ctx: OperationContext, handoffId: Id): Promise<{ rows: QuantityRow[]; withheld: number }> {
  const table = worktimeTimeQuantity;
  const total = await ctx.tx.select({ id: table.id }).from(table).where(and(eq(table.organizationId, ctx.organization.id), eq(table.handoffId, handoffId)));
  const read = await readWithAccess(ctx, {
    capability: EXPORT_CAPABILITY,
    subjectKind: handoffKind,
    subject: { person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId },
    tables: table,
    query: ({ where, select }) => ctx.tx.select({ id: table.id, value: table.value, ...select }).from(table)
      .where(and(eq(table.organizationId, ctx.organization.id), eq(table.handoffId, handoffId), where)),
  });
  const ids = read.filter(row => row.accessHidden.length === 0).map(row => row.id);
  const rows = ids.length === 0
    ? []
    : await ctx.tx.select().from(table).where(and(eq(table.organizationId, ctx.organization.id), inArray(table.id, ids))).orderBy(asc(table.relationshipId), asc(table.kind));
  return { rows, withheld: total.length - rows.length };
}

async function findHandoff(ctx: OperationContext, where: SQL | undefined): Promise<HandoffRow> {
  const [row] = await ctx.tx.select().from(worktimeHandoff)
    .where(and(eq(worktimeHandoff.organizationId, ctx.organization.id), where))
    .orderBy(desc(worktimeHandoff.revision))
    .limit(1);
  if (!row) throw refuse('not_found', 'handoff_not_found', 'handoffId');
  if ((await visibleSheetIds(ctx, row.sheetIds)).size !== row.sheetIds.length) throw refuse('no_access', 'export_required');
  return row;
}

async function detail(ctx: OperationContext, row: HandoffRow): Promise<HandoffDetail> {
  const [view] = await views(ctx, [row]);
  const { rows, withheld } = await quantitiesOf(ctx, row.id);
  return { ...view!, quantities: rows.map(quantityView), withheld };
}

export const handoff = defineQuery('worktime.handoff', async (ctx, input: { legalEntityId: Id; timePeriodId: Id; revision?: number | null }): Promise<HandoffDetail> => {
  requireExport(ctx);
  return detail(ctx, await findHandoff(ctx, and(
    eq(worktimeHandoff.legalEntityId, input.legalEntityId),
    eq(worktimeHandoff.periodId, input.timePeriodId),
    input.revision ? eq(worktimeHandoff.revision, input.revision) : undefined,
  )));
});

export const handoffById = defineQuery('worktime.handoffById', async (ctx, input: { handoffId: Id }): Promise<HandoffDetail> => {
  requireExport(ctx);
  return detail(ctx, await findHandoff(ctx, eq(worktimeHandoff.id, input.handoffId)));
});

export const handoffDiff = defineQuery('worktime.handoffDiff', async (ctx, input: { from: Id; to: Id }): Promise<{ from: HandoffView; to: HandoffView; rows: readonly DiffRow[]; withheld: number }> => {
  requireExport(ctx);
  const a = await findHandoff(ctx, eq(worktimeHandoff.id, input.from));
  const b = await findHandoff(ctx, eq(worktimeHandoff.id, input.to));
  if (a.periodId !== b.periodId) throw refuse('invalid_input', 'different_periods', 'to');
  const before = await quantitiesOf(ctx, a.id);
  const after = await quantitiesOf(ctx, b.id);
  const [from, to] = await views(ctx, [a, b]);
  return { from: from!, to: to!, rows: diff(before.rows, after.rows), withheld: before.withheld + after.withheld };
});

export const handoffs = defineQuery('worktime.handoffs', async (ctx, input: { legalEntityId?: Id | null }): Promise<readonly HandoffView[]> => {
  requireExport(ctx);
  const rows = await ctx.tx.select().from(worktimeHandoff)
    .where(and(eq(worktimeHandoff.organizationId, ctx.organization.id), input.legalEntityId ? eq(worktimeHandoff.legalEntityId, input.legalEntityId) : undefined))
    .orderBy(desc(worktimeHandoff.competence), desc(worktimeHandoff.revision))
    .limit(200);
  const visible = await visibleSheetIds(ctx, [...new Set(rows.flatMap(row => row.sheetIds))]);
  return views(ctx, rows.filter(row => row.sheetIds.every(id => visible.has(id))));
});

/** Payroll has already selected its run scope and population; this interface is not for routes. */
export async function handoffsForPayroll(ctx: OperationContext, input: { legalEntityId: Id; payPeriodRef: string }): Promise<readonly HandoffView[]> {
  const rows = await ctx.tx.selectDistinctOn([worktimeHandoff.periodId]).from(worktimeHandoff)
    .where(and(eq(worktimeHandoff.organizationId, ctx.organization.id), eq(worktimeHandoff.legalEntityId, input.legalEntityId),
      eq(worktimeHandoff.payPeriodRef, input.payPeriodRef)))
    .orderBy(asc(worktimeHandoff.periodId), desc(worktimeHandoff.revision));
  return views(ctx, rows);
}

/** Reads the authorized payroll population only, from the exact revision selected by the run. */
export async function quantitiesForPayroll(ctx: OperationContext, input: { legalEntityId: Id; handoffId: Id; relationshipIds: readonly Id[] }): Promise<readonly TimeQuantityView[]> {
  if (input.relationshipIds.length === 0) return [];
  const table = worktimeTimeQuantity;
  const rows = await ctx.tx.select().from(table).where(and(eq(table.organizationId, ctx.organization.id),
    eq(table.legalEntityId, input.legalEntityId), eq(table.handoffId, input.handoffId), inArray(table.relationshipId, [...input.relationshipIds])))
    .orderBy(asc(table.relationshipId), asc(table.kind), asc(table.id));
  return rows.map(quantityView);
}

export const acceptHandoff = defineCommand('worktime.acceptHandoff', async (ctx, input: { handoffId: Id; note?: string | null }): Promise<HandoffView> => {
  requireExport(ctx);
  const row = await findHandoff(ctx, eq(worktimeHandoff.id, input.handoffId));
  return recordHandoffAcceptance(ctx, row, input.note);
});

/** The run pins an exact revision from its own Legal Entity, without needing an export grant. */
export async function acceptPayrollHandoff(ctx: CommandContext, input: { legalEntityId: Id; handoffId: Id }): Promise<HandoffView> {
  const [row] = await ctx.tx.select().from(worktimeHandoff).where(and(eq(worktimeHandoff.organizationId, ctx.organization.id),
    eq(worktimeHandoff.legalEntityId, input.legalEntityId), eq(worktimeHandoff.id, input.handoffId)));
  if (!row) throw refuse('not_found', 'handoff_not_found', 'handoffId');
  return recordHandoffAcceptance(ctx, row);
}

async function recordHandoffAcceptance(ctx: CommandContext, row: HandoffRow, note?: string | null): Promise<HandoffView> {
  const [inserted] = await ctx.tx.insert(worktimeHandoffAcceptance).values({
    organizationId: ctx.organization.id,
    handoffId: row.id,
    acceptedAt: ctx.clock.now(),
    acceptedBy: actorId(ctx),
    note: cleanText(note, 'note'),
  }).onConflictDoNothing().returning();
  await recordAuditEvent(ctx, {
    action: inserted ? 'worktime.handoff.accepted' : 'worktime.handoff.accepted_again',
    subject: { kind: handoffKind, id: row.id, legalEntityId: row.legalEntityId },
    ...(inserted ? { changes: [{ table: worktimeHandoffAcceptance, id: inserted.id, fields: [worktimeHandoffAcceptance.acceptedAt] }] } : {}),
  });
  const [view] = await views(ctx, [row]);
  return view!;
}

export interface ExportProfileView {
  readonly id: Id | null;
  readonly legalEntityId: Id;
  readonly name: string;
  readonly mappings: readonly ProfileMapping[];
  readonly version: number;
}

export const exportProfile = defineQuery('worktime.exportProfile', async (ctx, input: { legalEntityId: Id }): Promise<ExportProfileView> => {
  requireExport(ctx);
  await authorize(ctx, { capability: EXPORT_CAPABILITY, subject: { personId: null, legalEntityId: input.legalEntityId }, classes: ['time'] });
  const [row] = await ctx.tx.select().from(worktimeExportProfile)
    .where(and(eq(worktimeExportProfile.organizationId, ctx.organization.id), eq(worktimeExportProfile.legalEntityId, input.legalEntityId)));
  return row
    ? { id: row.id, legalEntityId: row.legalEntityId, name: row.name, mappings: row.mappings, version: row.version }
    : { id: null, legalEntityId: input.legalEntityId, name: '', mappings: [], version: 0 };
});

const CODE = /^[A-Za-z0-9_.-]{1,40}$/;
const KIND = /^[a-z][a-z0-9_]{0,59}$/;

export const saveExportProfile = defineCommand('worktime.saveExportProfile', async (ctx, input: { legalEntityId: Id; name: string; mappings: readonly ProfileMapping[] }): Promise<ExportProfileView> => {
  requireExport(ctx);
  await authorize(ctx, { capability: EXPORT_CAPABILITY, subject: { personId: null, legalEntityId: input.legalEntityId }, classes: ['time'] });
  await getLegalEntity(ctx, { id: input.legalEntityId });
  const name = cleanText(input.name, 'name', 120);
  if (name === null) throw refuse('invalid_input', 'name_required', 'name');
  if (input.mappings.length > 200) throw refuse('invalid_input', 'too_many_mappings', 'mappings');
  input.mappings.forEach((mapping, index) => {
    if (!KIND.test(mapping.kind)) throw refuse('invalid_input', 'kind_invalid', `mappings.${index}.kind`);
    if (!CODE.test(mapping.code)) throw refuse('invalid_input', 'code_invalid', `mappings.${index}.code`);
    if (mapping.dayKind != null && !(DAY_KINDS as readonly string[]).includes(mapping.dayKind)) throw refuse('invalid_input', 'day_kind_invalid', `mappings.${index}.dayKind`);
  });
  const [existing] = await ctx.tx.select().from(worktimeExportProfile)
    .where(and(eq(worktimeExportProfile.organizationId, ctx.organization.id), eq(worktimeExportProfile.legalEntityId, input.legalEntityId)))
    .for('update');
  ctx.expectVersion(existing?.version ?? 0);
  const values = { name, mappings: [...input.mappings], updatedAt: ctx.clock.now(), updatedBy: actorId(ctx) };
  const [row] = existing
    ? await ctx.tx.update(worktimeExportProfile).set({ ...values, version: existing.version + 1 }).where(eq(worktimeExportProfile.id, existing.id)).returning()
    : await ctx.tx.insert(worktimeExportProfile).values({ organizationId: ctx.organization.id, legalEntityId: input.legalEntityId, ...values }).returning();
  if (!row) throw new TypeError('The Export Profile was not saved');
  await recordAuditEvent(ctx, {
    action: existing ? 'worktime.export_profile.changed' : 'worktime.export_profile.created',
    subject: { kind: exportProfileKind, id: row.id, legalEntityId: input.legalEntityId },
    changes: [{ table: worktimeExportProfile, id: row.id, fields: [worktimeExportProfile.name, worktimeExportProfile.mappings] }],
  });
  return { id: row.id, legalEntityId: row.legalEntityId, name: row.name, mappings: row.mappings, version: row.version };
});

export interface HandoffFile {
  readonly fileName: string;
  readonly content: string;
  readonly sha256: string;
  readonly rows: number;
  readonly withheld: number;
}

export const exportHandoff = defineCommand('worktime.exportHandoff', async (ctx, input: { handoffId: Id }): Promise<HandoffFile> => {
  requireExport(ctx);
  const row = await findHandoff(ctx, eq(worktimeHandoff.id, input.handoffId));
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const [profile] = await ctx.tx.select().from(worktimeExportProfile)
    .where(and(eq(worktimeExportProfile.organizationId, ctx.organization.id), eq(worktimeExportProfile.legalEntityId, row.legalEntityId)));
  const { rows: quantities, withheld } = await quantitiesOf(ctx, row.id);
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(quantities.map(item => item.personId))], purpose: 'formal' });
  const relationships = await factsMany(ctx, { relationshipIds: [...new Set(quantities.map(item => item.relationshipId))], date: LocalDate.parse(`${row.competence}-01`), groups: [] });
  const { content, rows } = toCsv({
    revision: row.revision,
    competence: row.competence,
    legalEntity: entity.displayName,
    mappings: profile?.mappings ?? [],
    quantities: quantities.map(item => ({
      registrationNumber: relationships.get(item.relationshipId)?.registrationNumber ?? null,
      relationshipId: item.relationshipId,
      name: names.get(item.personId) ?? null,
      kind: item.kind,
      unit: item.unit,
      dimensions: item.dimensions,
      premiumRate: item.premiumRate,
      origin: item.origin,
      originCompetence: item.originCompetence,
      value: item.value,
    })),
  });
  const sha256 = sha256Hex(content);
  const fileName = `time-handoff-${row.competence}-r${row.revision}.csv`;
  const [logged] = await ctx.tx.insert(worktimeHandoffExport).values({
    organizationId: ctx.organization.id,
    handoffId: row.id,
    profileId: profile?.id ?? null,
    profileVersion: profile?.version ?? null,
    fileName,
    sha256,
    rows,
    exportedAt: ctx.clock.now(),
    exportedBy: actorId(ctx),
  }).returning();
  if (!logged) throw new TypeError('The export was not logged');
  await recordAuditEvent(ctx, {
    action: 'worktime.handoff.exported',
    subject: { kind: handoffKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table: worktimeHandoffExport, id: logged.id, fields: [worktimeHandoffExport.sha256, worktimeHandoffExport.rows] }],
  });
  return { fileName, content, sha256, rows, withheld };
});
