/**
 * Reads of the `closing` group (lens queries). Every read about a person goes through the access
 * kernel on the sheet's subject columns; a row whose `time` fields the viewer's rule does not allow
 * is counted as `hidden`, never shown half.
 *
 * - `closingProgress(ctx, { timePeriodId?, legalEntityId? })`: the time administrator's first
 *   screen: the periods, and for one of them the sheets by Establishment in pipeline order
 *   (`blocked`, `ready`, `reviewed`, `closed`, `accepted` by payroll) with the attention counts
 *   (acquisition gaps and open Period Impacts).
 * - `timeSheets(ctx, { lens, timePeriodId?, state?, establishmentId? })`: sheets in the viewer's
 *   population (`time`: a specialist's Grant; `team`: the manager's current reports, never their
 *   own), each with its gates.
 * - `timeSheet(ctx, { lens, sheetId })`: one sheet with its gates, days, versions, waivers,
 *   Carried Differences and the provisional statement while it is open.
 * - `myStatements(ctx, { relationshipId? })` and `mySheetStatement(ctx, { sheetId })`: the worker's
 *   sheets, and one sheet's statement (the issued snapshot with what acknowledging needs, or the
 *   open sheet's provisional view). Any calendar month stays the `results` group's `myStatement`.
 * - `timeImpacts(ctx, { timePeriodId? })`: open Period Impacts of closed sheets, with the sheet each
 *   touches and the resolutions it allows.
 */
import { type SQL, and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { acceptanceToShow } from '../../../kernel/documents';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getEstablishment } from '../../../kernel/structure';
import type { Instant, LocalDate } from '../../../kernel/time';
import { worktimeHandoff, worktimeHandoffAcceptance } from '../handoff/schema';
import type { DayFacts } from './adapters';
import { type PeriodView, entityToday, findPeriod, periodViews } from './calendars';
import { MARK_STREAMS, evaluateSheets } from './close';
import { type ComputedState, type GateOutcome, computedState } from './domain/gates';
import { type StatementModel, renderStatement } from './domain/statement';
import { CLOSE_CAPABILITY, REVIEW_CAPABILITY, VIEW_CAPABILITY, timeSheetKind, worktimePeriods } from './kinds';
import { type SheetState, type WorkerResponse, type WaivableGate, worktimeCarriedDifference, worktimeGateWaiver, worktimeTimePeriod, worktimeTimeSheet } from './schema';
import { type SheetRow, maySheet, refuse } from './shared';
import { buildStatement } from './statement';

export type SheetLens = 'team' | 'time';

const LENS_CAPABILITY: Readonly<Record<SheetLens | 'me', PermissionCode>> = {
  me: 'huvela.self.use',
  team: 'huvela.team.use',
  time: VIEW_CAPABILITY,
};

/** The pipeline a closing moves through, in order: what the progress bar shows. */
export const PIPELINE = ['blocked', 'ready', 'reviewed', 'closed', 'accepted'] as const;
export type PipelineSegment = (typeof PIPELINE)[number];

/** The sheets the viewer reads through a lens, current versions by default, and how many were hidden for their `time` fields. */
async function visibleSheets(ctx: OperationContext, lens: SheetLens | 'me', filter: SQL | undefined, limit: number): Promise<{ rows: SheetRow[]; hidden: number }> {
  const table = worktimeTimeSheet;
  const read = await readWithAccess(ctx, {
    capability: LENS_CAPABILITY[lens],
    subjectKind: timeSheetKind,
    subject: { person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId },
    tables: table,
    selfOnly: lens === 'me',
    query: ({ where, select }) => ctx.tx.select({ id: table.id, workerResponse: table.workerResponse, ...select }).from(table)
      .where(and(eq(table.organizationId, ctx.organization.id), filter, where))
      .orderBy(asc(table.startsOn), asc(table.relationshipId))
      .limit(limit),
  });
  const ids = read.filter(row => row.accessHidden.length === 0).map(row => row.id);
  const hidden = read.length - ids.length;
  const rows = ids.length === 0
    ? []
    : await ctx.tx.select().from(table).where(and(eq(table.organizationId, ctx.organization.id), inArray(table.id, ids))).orderBy(asc(table.startsOn), asc(table.relationshipId));
  if (lens !== 'team') return { rows, hidden };
  // A manager never reviews their own sheet: it goes to their manager.
  const me = await linkedPersonOf(ctx);
  return { rows: rows.filter(row => row.personId !== me), hidden };
}

/** The sheets of a period that a hand-off payroll accepted includes. */
async function acceptedSheets(ctx: OperationContext, periodIds: readonly Id[]): Promise<Set<string>> {
  if (periodIds.length === 0) return new Set();
  const rows = await ctx.tx.select({ sheetIds: worktimeHandoff.sheetIds }).from(worktimeHandoff)
    .innerJoin(worktimeHandoffAcceptance, and(eq(worktimeHandoffAcceptance.organizationId, worktimeHandoff.organizationId), eq(worktimeHandoffAcceptance.handoffId, worktimeHandoff.id)))
    .where(and(eq(worktimeHandoff.organizationId, ctx.organization.id), inArray(worktimeHandoff.periodId, [...periodIds])));
  return new Set(rows.flatMap(row => row.sheetIds));
}

export interface SheetSummary {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string | null;
  readonly periodId: Id;
  readonly establishmentId: Id | null;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly sheetVersion: number;
  readonly state: SheetState;
  /** `ready` or `blocked` for an open sheet, computed from the gates; the stored state otherwise. */
  readonly computedState: ComputedState;
  /** Where the sheet is in the closing pipeline (`null` for a superseded or discarded version). */
  readonly segment: PipelineSegment | null;
  readonly workerResponse: WorkerResponse;
  readonly final: boolean;
  readonly gates: readonly GateOutcome[];
  readonly closedAt: Instant | null;
  readonly version: number;
}

async function summaries(ctx: OperationContext, sheets: readonly SheetRow[]): Promise<{ summaries: SheetSummary[]; days: Map<Id, readonly DayFacts[]> }> {
  const evaluated = await evaluateSheets(ctx, sheets);
  const accepted = await acceptedSheets(ctx, [...new Set(sheets.filter(sheet => sheet.state === 'closed').map(sheet => sheet.periodId))]);
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(sheets.map(sheet => sheet.personId))], purpose: 'everyday' });
  const days = new Map<Id, readonly DayFacts[]>();
  const out = sheets.map((sheet) => {
    const found = evaluated.get(sheet.id);
    if (found) days.set(sheet.id, found.days);
    const outcomes = found?.outcomes ?? [];
    const state = computedState(sheet.state, outcomes);
    const segment: PipelineSegment | null = state === 'closed'
      ? (accepted.has(sheet.id) ? 'accepted' : 'closed')
      : state === 'blocked' || state === 'ready' || state === 'reviewed' ? state : null;
    return {
      id: sheet.id,
      relationshipId: sheet.relationshipId,
      personId: sheet.personId,
      name: names.get(sheet.personId) ?? null,
      periodId: sheet.periodId,
      establishmentId: sheet.establishmentId,
      startsOn: sheet.startsOn,
      endsOn: sheet.endsOn,
      sheetVersion: sheet.sheetVersion,
      state: sheet.state,
      computedState: state,
      segment,
      workerResponse: sheet.workerResponse,
      final: sheet.final,
      gates: outcomes,
      closedAt: sheet.closedAt,
      version: sheet.version,
    };
  });
  return { summaries: out, days };
}

export interface EstablishmentProgress {
  readonly establishmentId: Id | null;
  readonly name: string | null;
  readonly counts: Readonly<Record<PipelineSegment, number>>;
  /** Sheets whose acquisition gate fails. */
  readonly acquisitionGaps: number;
  /** Open Period Impacts on its closed sheets. */
  readonly impacts: number;
}

export interface ClosingProgress {
  /** The recent periods, newest first, for choosing one. */
  readonly periods: readonly PeriodView[];
  /** The period shown: the one asked for, else the oldest not closed, else the newest. */
  readonly period: PeriodView | null;
  readonly establishments: readonly EstablishmentProgress[];
  /** The same visible sheets used to build the counts, for the period's drill-down. */
  readonly sheets: readonly SheetSummary[];
  readonly totals: EstablishmentProgress;
  /** Sheets in the population whose time records the viewer's access does not include. */
  readonly hidden: number;
}

const emptyCounts = (): Record<PipelineSegment, number> => ({ blocked: 0, ready: 0, reviewed: 0, closed: 0, accepted: 0 });

export const closingProgress = defineQuery('worktime.closingProgress', async (ctx, input: { timePeriodId?: Id | null; legalEntityId?: Id | null }): Promise<ClosingProgress> => {
  const rows = await ctx.tx.select().from(worktimeTimePeriod)
    .where(and(eq(worktimeTimePeriod.organizationId, ctx.organization.id), input.legalEntityId ? eq(worktimeTimePeriod.legalEntityId, input.legalEntityId) : undefined))
    .orderBy(desc(worktimeTimePeriod.startsOn))
    .limit(24);
  const periods = await periodViews(ctx, rows);
  const period = input.timePeriodId
    ? periods.find(item => item.id === input.timePeriodId) ?? (await periodViews(ctx, [await findPeriod(ctx, input.timePeriodId)]))[0] ?? null
    : [...periods].reverse().find(item => item.state === 'in_review') ?? periods.find(item => item.state === 'open') ?? periods[0] ?? null;
  const empty: EstablishmentProgress = { establishmentId: null, name: null, counts: emptyCounts(), acquisitionGaps: 0, impacts: 0 };
  if (!period) return { periods, period: null, establishments: [], sheets: [], totals: empty, hidden: 0 };
  const { rows: sheets, hidden } = await visibleSheets(ctx, 'time', and(eq(worktimeTimeSheet.periodId, period.id), eq(worktimeTimeSheet.isCurrent, true)), 5000);
  const { summaries: listed } = await summaries(ctx, sheets);
  const impacts = ctx.can(CLOSE_CAPABILITY) ? await worktimePeriods.impacts(ctx, { state: 'open' }) : [];
  const impactCount = new Map<Id, number>();
  for (const impact of impacts) impactCount.set(impact.lock.artifact.id, (impactCount.get(impact.lock.artifact.id) ?? 0) + 1);
  const places = new Map<string, { establishmentId: Id | null; counts: Record<PipelineSegment, number>; acquisitionGaps: number; impacts: number }>();
  const totals = { establishmentId: null, counts: emptyCounts(), acquisitionGaps: 0, impacts: 0 };
  for (const sheet of listed) {
    const key = sheet.establishmentId ?? '';
    const place = places.get(key) ?? { establishmentId: sheet.establishmentId, counts: emptyCounts(), acquisitionGaps: 0, impacts: 0 };
    const gap = sheet.gates.some(gate => gate.gate === 'acquisition' && !gate.passed) ? 1 : 0;
    const touched = impactCount.get(sheet.id) ?? 0;
    for (const target of [place, totals]) {
      if (sheet.segment) target.counts[sheet.segment] += 1;
      target.acquisitionGaps += gap;
      target.impacts += touched;
    }
    places.set(key, place);
  }
  const establishments: EstablishmentProgress[] = [];
  for (const place of places.values()) {
    const name = place.establishmentId ? (await getEstablishment(ctx, { id: place.establishmentId, on: period.startsOn }).catch(() => null))?.attributes?.name ?? null : null;
    establishments.push({ ...place, name });
  }
  establishments.sort((a, b) => (a.name ?? '\uffff').localeCompare(b.name ?? '\uffff'));
  return { periods, period, establishments, sheets: listed.sort(compareSheetNames), totals: { ...totals, name: null }, hidden };
});

export interface SheetList {
  readonly period: PeriodView | null;
  readonly sheets: readonly SheetSummary[];
  readonly hidden: number;
}

const compareSheetNames = (a: SheetSummary, b: SheetSummary) => (a.name ?? '').localeCompare(b.name ?? '');

/** The sheets a lens reads: a period's current sheets, or every open one when no period is named. */
async function sheetList(ctx: OperationContext, lens: SheetLens, input: { timePeriodId?: Id | null; state?: ComputedState | PipelineSegment | null; establishmentId?: Id | null }): Promise<SheetList> {
  const period = input.timePeriodId ? (await periodViews(ctx, [await findPeriod(ctx, input.timePeriodId)]))[0] ?? null : null;
  const { rows, hidden } = await visibleSheets(ctx, lens, and(
    eq(worktimeTimeSheet.isCurrent, true),
    input.timePeriodId ? eq(worktimeTimeSheet.periodId, input.timePeriodId) : inArray(worktimeTimeSheet.state, ['open', 'reviewed']),
    input.establishmentId ? eq(worktimeTimeSheet.establishmentId, input.establishmentId) : undefined,
  ), 2000);
  const dates = new Map<Id, LocalDate>();
  if (lens === 'team') {
    for (const id of new Set(rows.map(row => row.legalEntityId))) dates.set(id, await entityToday(ctx, id));
  }
  const reviewable = lens === 'team' ? rows.filter(row => row.endsOn <= dates.get(row.legalEntityId)!) : rows;
  const { summaries: listed } = await summaries(ctx, reviewable);
  const state = input.state ?? null;
  const filtered = state === null ? listed : listed.filter(sheet => sheet.computedState === state || sheet.segment === state);
  return { period, sheets: filtered.sort(compareSheetNames), hidden };
}

export const timeSheets = defineQuery('worktime.timeSheets', async (ctx, input: { lens: SheetLens; timePeriodId?: Id | null; state?: ComputedState | PipelineSegment | null; establishmentId?: Id | null }): Promise<SheetList> =>
  sheetList(ctx, input.lens, input));

export interface SheetVersionView {
  readonly id: Id;
  readonly sheetVersion: number;
  readonly state: SheetState;
  readonly workerResponse: WorkerResponse;
  readonly closedAt: Instant | null;
  readonly reopenReason: string | null;
  readonly statementVersionId: Id | null;
}

export interface SheetDetail extends SheetSummary {
  readonly days: readonly DayFacts[];
  readonly versions: readonly SheetVersionView[];
  readonly waivers: readonly { readonly gate: WaivableGate; readonly reason: string; readonly waivedAt: Instant }[];
  readonly carried: readonly { readonly id: Id; readonly originCompetence: string; readonly originDay: LocalDate | null; readonly quantities: Readonly<Record<string, number>> }[];
  /** What the closed version froze, by quantity kind. */
  readonly periodQuantities: Readonly<Record<string, number>> | null;
  readonly bankFindings: NonNullable<import('./schema').FrozenBank['findings']>;
  /** The provisional statement while the sheet is open. */
  readonly statement: { readonly model: StatementModel; readonly html: string } | null;
  readonly statementVersionId: Id | null;
  /** What the viewer may do now. */
  readonly can: { readonly review: boolean; readonly close: boolean; readonly waive: boolean; readonly reopen: boolean };
}

export const timeSheet = defineQuery('worktime.timeSheet', async (ctx, input: { lens: SheetLens; sheetId: Id }): Promise<SheetDetail> => {
  const { rows } = await visibleSheets(ctx, input.lens, eq(worktimeTimeSheet.id, input.sheetId), 1);
  const row = rows[0];
  if (!row) throw refuse('not_found', 'sheet_not_found', 'sheetId');
  const { summaries: [summary], days } = await summaries(ctx, [row]);
  const versions = await ctx.tx.select().from(worktimeTimeSheet)
    .where(and(eq(worktimeTimeSheet.organizationId, ctx.organization.id), eq(worktimeTimeSheet.seriesId, row.seriesId)))
    .orderBy(desc(worktimeTimeSheet.sheetVersion));
  const waivers = await ctx.tx.select().from(worktimeGateWaiver)
    .where(and(eq(worktimeGateWaiver.organizationId, ctx.organization.id), eq(worktimeGateWaiver.sheetId, row.id)));
  const carried = await ctx.tx.select().from(worktimeCarriedDifference)
    .where(and(eq(worktimeCarriedDifference.organizationId, ctx.organization.id), eq(worktimeCarriedDifference.targetSheetId, row.id)));
  const open = row.isCurrent && (row.state === 'open' || row.state === 'reviewed');
  const model = open ? await buildStatement(ctx, row, { provisional: true }) : null;
  const closer = await maySheet(ctx, row, CLOSE_CAPABILITY);
  const reviewer = closer || (input.lens === 'team' && await maySheet(ctx, row, REVIEW_CAPABILITY));
  return {
    ...summary!,
    days: days.get(row.id) ?? [],
    versions: versions.map(version => ({
      id: version.id,
      sheetVersion: version.sheetVersion,
      state: version.state,
      workerResponse: version.workerResponse,
      closedAt: version.closedAt,
      reopenReason: version.reopenReason,
      statementVersionId: version.statementVersionId,
    })),
    waivers: waivers.map(waiver => ({ gate: waiver.gate, reason: waiver.reason, waivedAt: waiver.waivedAt })),
    carried: carried.map(item => ({ id: item.id, originCompetence: item.originCompetence, originDay: item.originDay, quantities: item.quantities })),
    periodQuantities: row.frozen?.periodQuantities ?? null,
    bankFindings: row.frozen?.bank?.findings ?? [],
    statement: model ? { model, html: renderStatement(model) } : null,
    statementVersionId: row.statementVersionId,
    can: {
      review: open && row.state === 'open' && reviewer,
      close: open && closer,
      waive: open && closer,
      reopen: row.isCurrent && row.state === 'closed' && closer && ctx.can('huvela.time.reopen'),
    },
  };
});

export interface MyStatementItem {
  readonly sheetId: Id;
  readonly relationshipId: Id;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly sheetVersion: number;
  readonly state: SheetState;
  readonly workerResponse: WorkerResponse;
  readonly provisional: boolean;
  /** Whether the issued statement waits for the worker's answer. */
  readonly awaitingResponse: boolean;
}

export const myStatements = defineQuery('worktime.myStatements', async (ctx, input: { relationshipId?: Id | null }): Promise<{ linked: boolean; items: readonly MyStatementItem[] }> => {
  const me = await linkedPersonOf(ctx);
  if (me === null) return { linked: false, items: [] };
  const { rows } = await visibleSheets(ctx, 'me', and(
    eq(worktimeTimeSheet.personId, me),
    input.relationshipId ? eq(worktimeTimeSheet.relationshipId, input.relationshipId) : undefined,
    inArray(worktimeTimeSheet.state, ['open', 'reviewed', 'closed', 'superseded']),
  ), 120);
  const items = rows.map(row => ({
    sheetId: row.id,
    relationshipId: row.relationshipId,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    sheetVersion: row.sheetVersion,
    state: row.state,
    workerResponse: row.workerResponse,
    provisional: row.state === 'open' || row.state === 'reviewed',
    awaitingResponse: row.isCurrent && row.state === 'closed' && row.workerResponse === 'pending',
  }));
  return { linked: true, items: items.sort((a, b) => b.startsOn.localeCompare(a.startsOn) || b.sheetVersion - a.sheetVersion) };
});

export interface MySheetStatement {
  readonly sheetId: Id;
  readonly provisional: boolean;
  readonly model: StatementModel;
  /** The issued snapshot as stored while it waits for an answer; the rendered model otherwise. */
  readonly html: string;
  /** What acknowledging needs, while the issued statement waits for a response. */
  readonly acknowledgement: { readonly contentHash: string; readonly statement: string; readonly locale: string } | null;
  readonly workerResponse: WorkerResponse;
  readonly availableAt: Instant | null;
  readonly canContest: boolean;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly sheetVersion: number;
  readonly isCurrent: boolean;
  readonly version: number;
}

export const mySheetStatement = defineQuery('worktime.mySheetStatement', async (ctx, input: { sheetId: Id }): Promise<MySheetStatement> => {
  const me = await linkedPersonOf(ctx);
  if (me === null) throw refuse('not_found', 'sheet_not_found', 'sheetId');
  const { rows } = await visibleSheets(ctx, 'me', and(eq(worktimeTimeSheet.id, input.sheetId), eq(worktimeTimeSheet.personId, me)), 1);
  const row = rows[0];
  if (!row || row.state === 'discarded') throw refuse('not_found', 'sheet_not_found', 'sheetId');
  const provisional = row.state === 'open' || row.state === 'reviewed';
  const model = row.frozen?.statement ?? await buildStatement(ctx, row, { provisional });
  const shown = row.acceptanceRequestId ? await acceptanceToShow(ctx, { requestId: row.acceptanceRequestId, locale: model.locale }) : null;
  const waiting = row.isCurrent && row.workerResponse !== 'acknowledged' && shown?.request.state === 'pending';
  return {
    sheetId: row.id,
    provisional,
    model,
    html: shown && shown.content.kind === 'html' ? shown.content.html : renderStatement(model),
    acknowledgement: waiting && shown ? { contentHash: shown.contentHash, statement: shown.statement, locale: shown.locale } : null,
    workerResponse: row.workerResponse,
    availableAt: row.availableAt,
    canContest: row.isCurrent,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    sheetVersion: row.sheetVersion,
    isCurrent: row.isCurrent,
    version: row.version,
  };
});

export interface ImpactItem {
  readonly id: Id;
  readonly sheetId: Id;
  readonly relationshipId: Id;
  readonly name: string | null;
  readonly periodId: Id;
  readonly stream: string | null;
  readonly timeline: string | null;
  readonly touched: { readonly from: LocalDate; readonly to: LocalDate | null };
  readonly recordedAt: Instant;
  /** `carry` is offered only when the write did not change marks. */
  readonly resolutions: readonly ('reopen' | 'carry' | 'no_effect')[];
  readonly version: number;
}

export const timeImpacts = defineQuery('worktime.timeImpacts', async (ctx, input: { timePeriodId?: Id | null }): Promise<{ items: readonly ImpactItem[]; hidden: number }> => {
  if (!ctx.can(CLOSE_CAPABILITY)) throw refuse('no_access', 'close_required');
  const impacts = await worktimePeriods.impacts(ctx, { state: 'open' });
  if (impacts.length === 0) return { items: [], hidden: 0 };
  const { rows, hidden } = await visibleSheets(ctx, 'time', and(
    inArray(worktimeTimeSheet.id, [...new Set(impacts.map(impact => impact.lock.artifact.id))]),
    input.timePeriodId ? eq(worktimeTimeSheet.periodId, input.timePeriodId) : undefined,
  ), 5000);
  const byId = new Map(rows.map(sheet => [sheet.id, sheet]));
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(rows.map(sheet => sheet.personId))], purpose: 'everyday' });
  const items = impacts.flatMap((impact) => {
    const sheet = byId.get(impact.lock.artifact.id);
    if (!sheet) return [];
    const marks = impact.stream !== null && MARK_STREAMS.includes(impact.stream);
    return [{
      id: impact.id,
      sheetId: sheet.id,
      relationshipId: sheet.relationshipId,
      name: names.get(sheet.personId) ?? null,
      periodId: sheet.periodId,
      stream: impact.stream,
      timeline: impact.timeline,
      touched: impact.touched,
      recordedAt: impact.recordedAt,
      resolutions: marks ? ['reopen', 'no_effect'] as const : ['reopen', 'carry', 'no_effect'] as const,
      version: impact.version,
    }];
  });
  return { items, hidden };
});
