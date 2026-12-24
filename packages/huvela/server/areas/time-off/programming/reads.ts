/**
 * The group's reads, each through the access module under a lens:
 *
 * - `myVacation(ctx)`: the worker's own lots with what must be used by when, their programmings,
 *   what waits for their Acceptance and the 13th-advance election (For me).
 * - `vacationOf(ctx, { relationshipId, lens })`: the same for one relationship (Person Record tab,
 *   My team, HR).
 * - `programmingDetail(ctx, { id, lens })`: one programming with its periods, checks, exceptions,
 *   the Acceptance's state and the notice.
 * - `programmingWorklist(ctx, { legalEntityId? })`: HR's lists: to program, waiting for the worker,
 *   notice to issue.
 * - `vacationRisks(ctx, { legalEntityId?, unitId?, lens })`: every lot at risk, by bucket, computed
 *   at read time against the latest feasible notice date.
 * - `programmingBoard(ctx, { legalEntityId?, unitId?, from, to, lens })`: a unit's people with
 *   their lots, deadlines, programmed periods and other absences, for the board.
 * - `previewProgramming(ctx, input)`: the pack's review of a placement without writing anything,
 *   so the board and the forms show the checks live.
 *
 * A relationship whose Country Pack has no vacation rules answers `unsupported` (the screens say
 * statutory vacation is not computed there), never a computed zero.
 */
import { type SQL, and, desc, eq, getTableColumns, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { acceptanceStatus } from '../../../kernel/documents';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { timeOffEntitlementLot } from '../entitlements/schema';
import { type Lens, LENS_CAPABILITY, authorizeAbout, readAnchored } from '../entitlements/access';
import { type RiskReading, riskOf } from './domain/risk';
import { HOLDING_STATES, type ProgrammingState, type RiskBucket } from './domain/states';
import { notFound } from './errors';
import { type RelationshipFacts, alertLeadDays, checkInput, lotOf, programmingParameters, relationshipFacts, todayFor, vacationRulesFor } from './facts';
import { lotKind } from '../entitlements/kinds';
import { programmingKind } from './kinds';
import { type RegimeLot, awayBetween, regimeLots } from './links';
import type { ProgrammingIssue, ProgrammingReview, StudentFacts, ThirteenthAdvanceWindow, WorkerChoice } from './ports';
import { timeOffBrThirteenthAdvanceElection, timeOffProgrammingException, timeOffVacationPeriod, timeOffVacationProgramming } from './schema';

type ProgrammingRow = typeof timeOffVacationProgramming.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Views

export interface LotView {
  readonly id: Id;
  readonly regimeCode: string;
  readonly sequence: number;
  readonly earnFrom: LocalDate;
  readonly earnTo: LocalDate;
  readonly availableFrom: LocalDate;
  readonly useBy: LocalDate | null;
  readonly state: RegimeLot['state'];
  readonly stateReason: string | null;
  readonly earned: number;
  readonly taken: number;
  readonly scheduled: number;
  readonly sold: number;
  readonly reserved: number;
  /** Days still free to program. */
  readonly available: number;
  readonly risk: RiskReading;
  readonly cashOut: { readonly maxDays: number; readonly requestBy: LocalDate | null } | null;
  readonly basis: RegimeLot['basis'];
}

export interface PeriodView {
  readonly sequence: number;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly days: number;
  readonly lateDays: number;
  readonly payBy: LocalDate;
  readonly absenceId: Id | null;
}

export interface ProgrammingView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly legalEntityId: Id;
  readonly lotId: Id | null;
  readonly lotSequence: number | null;
  readonly regimeCode: string;
  readonly door: 'proposal' | 'employer';
  readonly state: ProgrammingState;
  readonly soldDays: number;
  readonly soldWithPeriod: number;
  readonly thirteenthAdvance: boolean;
  readonly student: StudentFacts | null;
  readonly noticeOn: LocalDate | null;
  readonly note: string | null;
  readonly onBehalf: boolean;
  readonly periods: readonly PeriodView[];
  readonly issues: readonly ProgrammingIssue[];
  readonly acceptances: readonly WorkerChoice[];
  readonly approvalCaseId: Id | null;
  readonly choicesAcceptanceId: Id | null;
  readonly noticeDocumentId: Id | null;
  readonly noticeAcceptanceId: Id | null;
  readonly version: number;
}

export interface ProgrammingDetail extends ProgrammingView {
  readonly exceptions: readonly { readonly code: string; readonly level: string; readonly periodIndex: number | null; readonly reason: string; readonly decidedAt: string }[];
  readonly choicesAcceptance: { readonly state: string; readonly acceptedAt: string | null } | null;
  readonly noticeAcknowledgement: { readonly state: string; readonly acceptedAt: string | null } | null;
  readonly pins: readonly { readonly key: string; readonly version: string; readonly release: string }[];
}

export interface ElectionView {
  readonly id: Id;
  readonly year: number;
  readonly requestedOn: LocalDate;
  readonly state: 'requested' | 'withdrawn';
  readonly version: number;
}

export type VacationOfView
  = | {
    readonly status: 'supported';
    readonly relationshipId: Id;
    readonly asOf: LocalDate;
    readonly noticeDays: number;
    readonly lots: readonly LotView[];
    readonly programmings: readonly ProgrammingView[];
    readonly election: ElectionView | null;
    readonly electionWindow: ThirteenthAdvanceWindow | null;
  }
  | { readonly status: 'unsupported'; readonly relationshipId: Id };

// ---------------------------------------------------------------------------------------------
// Helpers

async function namesOf(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  if (personIds.length === 0) return new Map();
  return people(ctx).displayNames(ctx, { personIds: [...new Set(personIds)], purpose: 'everyday' });
}

async function programmingRows(ctx: OperationContext, lens: Lens, conditions: readonly SQL[]): Promise<ProgrammingRow[]> {
  const rows = await readAnchored<ProgrammingRow>(ctx, {
    lens,
    subjectKind: programmingKind,
    table: timeOffVacationProgramming,
    query: (access, select) => ctx.tx.select({ ...getTableColumns(timeOffVacationProgramming), ...select }).from(timeOffVacationProgramming)
      .where(and(eq(timeOffVacationProgramming.organizationId, ctx.organization.id), ...conditions, access))
      .orderBy(desc(timeOffVacationProgramming.createdAt)),
  });
  return rows.filter(row => row.accessHidden.length === 0) as unknown as ProgrammingRow[];
}

async function periodsOfMany(ctx: OperationContext, ids: readonly Id[]): Promise<ReadonlyMap<Id, PeriodView[]>> {
  const out = new Map<Id, PeriodView[]>();
  if (ids.length === 0) return out;
  const rows = await ctx.tx.select().from(timeOffVacationPeriod)
    .where(and(eq(timeOffVacationPeriod.organizationId, ctx.organization.id), inArray(timeOffVacationPeriod.programmingId, [...ids])));
  for (const row of rows.sort((a, b) => a.sequence - b.sequence)) {
    const list = out.get(row.programmingId) ?? [];
    list.push({ sequence: row.sequence, startsOn: row.startsOn, endsOn: row.endsOn, days: row.days, lateDays: row.lateDays, payBy: row.payBy, absenceId: row.absenceId });
    out.set(row.programmingId, list);
  }
  return out;
}

function viewOf(row: ProgrammingRow, periods: readonly PeriodView[], names: ReadonlyMap<Id, string>): ProgrammingView {
  return {
    id: row.id,
    relationshipId: row.relationshipId,
    personId: row.personId,
    personName: names.get(row.personId) ?? null,
    legalEntityId: row.legalEntityId,
    lotId: row.lotId,
    lotSequence: row.lotSequence,
    regimeCode: row.regimeCode,
    door: row.door,
    state: row.state,
    soldDays: row.soldDays,
    soldWithPeriod: row.soldWithPeriod,
    thirteenthAdvance: row.thirteenthAdvance,
    student: row.student ?? null,
    noticeOn: row.noticeOn,
    note: row.note,
    onBehalf: row.onBehalf,
    periods,
    issues: row.review?.issues ?? [],
    acceptances: row.review?.acceptances ?? [],
    approvalCaseId: row.approvalCaseId,
    choicesAcceptanceId: row.choicesAcceptanceId,
    noticeDocumentId: row.noticeDocumentId,
    noticeAcceptanceId: row.noticeAcceptanceId,
    version: row.version,
  };
}

async function viewsOf(ctx: OperationContext, rows: readonly ProgrammingRow[]): Promise<ProgrammingView[]> {
  const periods = await periodsOfMany(ctx, rows.map(row => row.id));
  const names = await namesOf(ctx, rows.map(row => row.personId));
  return rows.map(row => viewOf(row, periods.get(row.id) ?? [], names));
}

/** The ids of the statutory lots of some relationships the viewer reaches under a lens (the access log is written). */
async function visibleLots(ctx: OperationContext, lens: Lens, relationshipIds: readonly Id[]): Promise<Set<Id>> {
  if (relationshipIds.length === 0) return new Set();
  const rows = await readAnchored<{ id: Id }>(ctx, {
    lens,
    subjectKind: lotKind,
    table: timeOffEntitlementLot,
    query: (access, select) => ctx.tx.select({ id: timeOffEntitlementLot.id, ...select }).from(timeOffEntitlementLot)
      .where(and(
        eq(timeOffEntitlementLot.organizationId, ctx.organization.id),
        inArray(timeOffEntitlementLot.relationshipId, [...relationshipIds]),
        eq(timeOffEntitlementLot.source, 'regime'),
        access,
      )),
  });
  return new Set(rows.filter(row => row.accessHidden.length === 0).map(row => row.id));
}

/** The lots of a relationship with their risk and cash-out window, as of a date. */
async function lotViews(ctx: OperationContext, input: { relationshipId: Id; legalEntityId: Id; asOf: LocalDate; programmings: readonly ProgrammingRow[]; visible?: ReadonlySet<Id> }): Promise<LotView[]> {
  const rules = await vacationRulesFor(ctx, input.legalEntityId, input.asOf);
  if (!rules) return [];
  const lots = (await regimeLots(ctx, { relationshipId: input.relationshipId, asOf: input.asOf }))
    .filter(lot => rules.regimes.includes(lot.regimeCode) && (input.visible?.has(lot.id) ?? true));
  const parameters = await programmingParameters(ctx, input.relationshipId, input.asOf);
  const lead = await alertLeadDays(ctx, input.relationshipId, input.asOf);
  return lots.map((lot) => {
    const windows = rules.windows({ regimeCode: lot.regimeCode, earnTo: lot.earnTo, entitledDays: lot.earned, on: input.asOf });
    const found = 'status' in windows ? null : windows;
    const noticeDays = Math.max(parameters.noticeDays, found?.noticeDays ?? 0);
    const asked = input.programmings.some(row => row.lotId === lot.id && row.soldDays > 0 && HOLDING_STATES.includes(row.state));
    return {
      id: lot.id,
      regimeCode: lot.regimeCode,
      sequence: lot.sequence,
      earnFrom: lot.earnFrom,
      earnTo: lot.earnTo,
      availableFrom: lot.availableFrom,
      useBy: lot.useBy,
      state: lot.state,
      stateReason: lot.stateReason,
      earned: lot.earned,
      taken: lot.taken,
      scheduled: lot.scheduled,
      sold: lot.sold,
      reserved: lot.reserved,
      available: lot.available,
      risk: riskOf({
        asOf: input.asOf,
        state: lot.state,
        useBy: lot.useBy,
        unprogrammedDays: lot.available,
        noticeDays,
        leadDays: lead,
        cashOutRequestBy: found?.cashOutRequestBy ?? null,
        cashOutAsked: asked || lot.sold > 0,
      }),
      cashOut: found?.cashOutRequestBy ? { maxDays: Math.max(found.cashOutMaxDays - lot.sold, 0), requestBy: found.cashOutRequestBy } : null,
      basis: lot.basis,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// One relationship

export const vacationOf = defineQuery('time-off.vacationOf', async (ctx, input: { relationshipId: Id; lens: Lens }): Promise<VacationOfView> => {
  const legalEntityId = (await people(ctx).employment(ctx, { relationshipId: input.relationshipId }))?.legalEntityId;
  if (!legalEntityId) throw notFound('employment_relationship');
  const asOf = await todayFor(ctx, legalEntityId);
  const relationship = await relationshipFacts(ctx, input.relationshipId, asOf);
  // The access module decides: the viewer reaches this relationship's lots and programmings, or nothing of it is said.
  const rows = await programmingRows(ctx, input.lens, [eq(timeOffVacationProgramming.relationshipId, relationship.id)]);
  const visible = await visibleLots(ctx, input.lens, [relationship.id]);
  if (rows.length === 0 && visible.size === 0) throw notFound('employment_relationship');
  const rules = await vacationRulesFor(ctx, relationship.legalEntityId, asOf);
  if (!rules) return { status: 'unsupported', relationshipId: relationship.id };
  const parameters = await programmingParameters(ctx, relationship.id, asOf);
  const lots = await lotViews(ctx, { relationshipId: relationship.id, legalEntityId: relationship.legalEntityId, asOf, programmings: rows, visible });
  const year = LocalDate.parts(asOf).year;
  const [election] = await ctx.tx.select().from(timeOffBrThirteenthAdvanceElection)
    .where(and(eq(timeOffBrThirteenthAdvanceElection.organizationId, ctx.organization.id), eq(timeOffBrThirteenthAdvanceElection.relationshipId, relationship.id), eq(timeOffBrThirteenthAdvanceElection.year, year)));
  return {
    status: 'supported',
    relationshipId: relationship.id,
    asOf,
    noticeDays: parameters.noticeDays,
    lots,
    programmings: await viewsOf(ctx, rows),
    election: election ? { id: election.id, year: election.year, requestedOn: election.requestedOn, state: election.state, version: election.version } : null,
    electionWindow: rules.thirteenthAdvance({ year, on: asOf }),
  };
});

/** The viewer's own vacation, for every relationship of theirs in force today. */
export const myVacation = defineQuery('time-off.myVacation', async (ctx, _input: Record<string, never>): Promise<{ linked: boolean; relationships: readonly VacationOfView[] }> => {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return { linked: false, relationships: [] };
  const on = today(ctx.clock, TimeZone.utc);
  const relationships = await people(ctx).relationshipsOf(ctx, { personId, on });
  const views: VacationOfView[] = [];
  for (const relationship of relationships) views.push(await vacationOf(ctx, { relationshipId: relationship.relationshipId, lens: 'self' }));
  return { linked: true, relationships: views };
});

export const programmingDetail = defineQuery('time-off.programmingDetail', async (ctx, input: { id: Id; lens: Lens }): Promise<ProgrammingDetail> => {
  const [row] = await programmingRows(ctx, input.lens, [eq(timeOffVacationProgramming.id, input.id)]);
  if (!row) throw notFound('time_off_vacation_programming');
  const [view] = await viewsOf(ctx, [row]);
  const exceptions = await ctx.tx.select().from(timeOffProgrammingException)
    .where(and(eq(timeOffProgrammingException.organizationId, ctx.organization.id), eq(timeOffProgrammingException.programmingId, row.id)));
  const choices = row.choicesAcceptanceId ? await acceptanceStatus(ctx, { requestId: row.choicesAcceptanceId }) : null;
  const notice = row.noticeAcceptanceId ? await acceptanceStatus(ctx, { requestId: row.noticeAcceptanceId }) : null;
  return {
    ...view!,
    exceptions: exceptions.map(item => ({ code: item.checkCode, level: item.level, periodIndex: item.periodIndex, reason: item.reason, decidedAt: item.decidedAt })),
    choicesAcceptance: choices ? { state: choices.state, acceptedAt: choices.acceptedAt } : null,
    noticeAcknowledgement: notice ? { state: notice.state, acceptedAt: notice.acceptedAt } : null,
    pins: (row.review?.pins ?? []).map(pin => ({ key: pin.key, version: pin.version, release: pin.release })),
  };
});

/** The confirmed grant behind a payroll handoff, not an HR lens or a screen read. */
export async function confirmedVacationGrant(ctx: OperationContext, input: { programmingId: Id; relationshipId: Id }) {
  const [row] = await ctx.tx.select({
    legalEntityId: timeOffVacationProgramming.legalEntityId,
    soldDays: timeOffVacationProgramming.soldDays,
    thirteenthAdvance: timeOffVacationProgramming.thirteenthAdvance,
  }).from(timeOffVacationProgramming).where(and(
    eq(timeOffVacationProgramming.organizationId, ctx.organization.id),
    eq(timeOffVacationProgramming.id, input.programmingId),
    eq(timeOffVacationProgramming.relationshipId, input.relationshipId),
    eq(timeOffVacationProgramming.state, 'confirmed'),
  ));
  if (!row) return null;
  return { ...row, periods: (await periodsOfMany(ctx, [input.programmingId])).get(input.programmingId) ?? [] };
}

// ---------------------------------------------------------------------------------------------
// HR's worklists

export interface Worklist {
  readonly toProgram: readonly ProgrammingView[];
  readonly awaitingAcceptance: readonly ProgrammingView[];
  readonly noticeToIssue: readonly ProgrammingView[];
  readonly pending: readonly ProgrammingView[];
}

export const programmingWorklist = defineQuery('time-off.programmingWorklist', async (ctx, input: { legalEntityId?: Id | null }): Promise<Worklist> => {
  const states: ProgrammingState[] = ['awaiting_programming', 'awaiting_acceptance', 'confirmed', 'pending'];
  const rows = await programmingRows(ctx, 'hr', [
    inArray(timeOffVacationProgramming.state, states),
    ...(input.legalEntityId ? [eq(timeOffVacationProgramming.legalEntityId, input.legalEntityId)] : []),
  ]);
  const relevant = rows.filter(row => row.state !== 'confirmed' || row.noticeDocumentId === null);
  const views = await viewsOf(ctx, relevant);
  return {
    toProgram: views.filter(view => view.state === 'awaiting_programming'),
    awaitingAcceptance: views.filter(view => view.state === 'awaiting_acceptance'),
    noticeToIssue: views.filter(view => view.state === 'confirmed' && view.noticeDocumentId === null),
    pending: views.filter(view => view.state === 'pending'),
  };
});

// ---------------------------------------------------------------------------------------------
// Vacation at risk and the board

export interface RiskItem {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly legalEntityId: Id;
  readonly lotId: Id;
  readonly sequence: number;
  readonly bucket: RiskBucket;
  readonly useBy: LocalDate | null;
  readonly latestStart: LocalDate | null;
  readonly latestNotice: LocalDate | null;
  readonly overdueSince: LocalDate | null;
  readonly unprogrammedDays: number;
  readonly cashOutRequestBy: LocalDate | null;
}

export interface RisksView {
  readonly asOf: LocalDate | null;
  readonly items: readonly RiskItem[];
  readonly counts: Readonly<Record<RiskBucket, number>>;
}

const MAX_RELATIONSHIPS = 300;

/** The relationships with statutory lots in the viewer's population, optionally narrowed to an entity or a unit. */
async function relationshipsWithLots(ctx: OperationContext, input: { lens: Lens; legalEntityId?: Id | null; unitId?: Id | null; on: LocalDate }) {
  const unit = input.unitId ? await people(ctx).inUnitsWhere(ctx, { unitIds: [input.unitId], on: input.on, column: timeOffEntitlementLot.relationshipId }) : null;
  const rows = await readAnchored<{ id: Id; relationshipId: Id; personId: Id; legalEntityId: Id }>(ctx, {
    lens: input.lens,
    subjectKind: lotKind,
    table: timeOffEntitlementLot,
    query: (access, select) => ctx.tx.select({
      id: timeOffEntitlementLot.id,
      relationshipId: timeOffEntitlementLot.relationshipId,
      personId: timeOffEntitlementLot.personId,
      legalEntityId: timeOffEntitlementLot.legalEntityId,
      ...select,
    })
      .from(timeOffEntitlementLot)
      .where(and(
        eq(timeOffEntitlementLot.organizationId, ctx.organization.id),
        eq(timeOffEntitlementLot.source, 'regime'),
        inArray(timeOffEntitlementLot.state, ['accruing', 'vested', 'needs_review']),
        ...(input.legalEntityId ? [eq(timeOffEntitlementLot.legalEntityId, input.legalEntityId)] : []),
        ...(unit ? [unit] : []),
        access,
      )),
  });
  const seen = new Map<Id, { relationshipId: Id; personId: Id; legalEntityId: Id; lots: Set<Id> }>();
  for (const row of rows) {
    if (row.accessHidden.length > 0 || !row.relationshipId || !row.personId || !row.legalEntityId) continue;
    const found = seen.get(row.relationshipId) ?? { relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId, lots: new Set<Id>() };
    found.lots.add(row.id);
    seen.set(row.relationshipId, found);
  }
  // Through the team lens the viewer's reports, never the viewer themself (their own page is For me).
  const own = input.lens === 'team' ? await linkedPersonOf(ctx) : null;
  const dates = new Map<Id, LocalDate>();
  const active: { relationshipId: Id; personId: Id; legalEntityId: Id; lots: Set<Id>; asOf: LocalDate }[] = [];
  for (const subject of seen.values()) {
    if (subject.personId === own) continue;
    const asOf = dates.get(subject.legalEntityId) ?? await todayFor(ctx, subject.legalEntityId);
    dates.set(subject.legalEntityId, asOf);
    // The lot can outlive employment (including while termination subscribers are pending).
    // Only relationships in force today have live programming rules and belong in these lists.
    if (await people(ctx).workSetting(ctx, { relationshipId: subject.relationshipId, on: asOf }) === null) continue;
    active.push({ ...subject, asOf });
    if (active.length === MAX_RELATIONSHIPS) break;
  }
  return active;
}

export const vacationRisks = defineQuery('time-off.vacationRisks', async (ctx, input: { legalEntityId?: Id | null; unitId?: Id | null; lens: Lens }): Promise<RisksView> => {
  const counts: Record<RiskBucket, number> = { to_program: 0, notice_due: 0, expiring: 0, overdue: 0, cash_out_window_open: 0 };
  const items: RiskItem[] = [];
  let asOf: LocalDate | null = null;
  const probeOn = today(ctx.clock, TimeZone.utc);
  const subjects = await relationshipsWithLots(ctx, { lens: input.lens, legalEntityId: input.legalEntityId ?? null, unitId: input.unitId ?? null, on: probeOn });
  const names = await namesOf(ctx, subjects.map(item => item.personId));
  for (const subject of subjects) {
    const entityToday = subject.asOf;
    asOf ??= entityToday;
    const programmings = await ctx.tx.select().from(timeOffVacationProgramming)
      .where(and(eq(timeOffVacationProgramming.organizationId, ctx.organization.id), eq(timeOffVacationProgramming.relationshipId, subject.relationshipId)));
    for (const lot of await lotViews(ctx, { relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId, asOf: entityToday, programmings, visible: subject.lots })) {
      if (!lot.risk.bucket) continue;
      counts[lot.risk.bucket]++;
      items.push({
        relationshipId: subject.relationshipId,
        personId: subject.personId,
        personName: names.get(subject.personId) ?? null,
        legalEntityId: subject.legalEntityId,
        lotId: lot.id,
        sequence: lot.sequence,
        bucket: lot.risk.bucket,
        useBy: lot.useBy,
        latestStart: lot.risk.latestStart,
        latestNotice: lot.risk.latestNotice,
        overdueSince: lot.risk.overdueSince,
        unprogrammedDays: lot.available,
        cashOutRequestBy: lot.cashOut?.requestBy ?? null,
      });
    }
  }
  const order: readonly RiskBucket[] = ['overdue', 'expiring', 'notice_due', 'to_program', 'cash_out_window_open'];
  items.sort((a, b) => order.indexOf(a.bucket) - order.indexOf(b.bucket) || LocalDate.compare(a.latestNotice ?? a.cashOutRequestBy ?? probeOn, b.latestNotice ?? b.cashOutRequestBy ?? probeOn));
  return { asOf, items, counts };
});

/** Summary for a caller which already resolved aggregate access to these relationships. */
export const vacationLotFacts = defineQuery('time-off.vacationLotFacts', async (ctx, { relationshipIds, on }: { relationshipIds: readonly Id[]; on: LocalDate }) => {
  if (!relationshipIds.length) return [];
  const lots = await ctx.tx.selectDistinct({ relationshipId: timeOffEntitlementLot.relationshipId, legalEntityId: timeOffEntitlementLot.legalEntityId })
    .from(timeOffEntitlementLot).where(and(eq(timeOffEntitlementLot.organizationId, ctx.organization.id),
      inArray(timeOffEntitlementLot.relationshipId, relationshipIds), eq(timeOffEntitlementLot.source, 'regime')));
  const out = [];
  for (const { relationshipId, legalEntityId } of lots) {
    const readings = await lotViews(ctx, { relationshipId, legalEntityId, asOf: on, programmings: [] });
    if (!readings.length) continue;
    out.push({ relationship: relationshipId, from: on, to: on,
      available_lots: readings.filter(lot => lot.available > 0 && lot.state === 'vested').length,
      at_risk_lots: readings.filter(lot => lot.risk.bucket === 'notice_due' || lot.risk.bucket === 'expiring' || lot.risk.bucket === 'overdue').length,
    });
  }
  return out;
});

export interface BoardRow {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly legalEntityId: Id;
  readonly lots: readonly LotView[];
  readonly periods: readonly (PeriodView & { readonly programmingId: Id; readonly state: ProgrammingState; readonly lotId: Id | null })[];
  readonly otherAbsences: readonly { readonly from: LocalDate; readonly to: LocalDate }[];
}

export const programmingBoard = defineQuery('time-off.programmingBoard', async (ctx, input: { legalEntityId?: Id | null; unitId?: Id | null; from: LocalDate; to: LocalDate; lens: Lens }): Promise<{ from: LocalDate; to: LocalDate; rows: readonly BoardRow[]; canProgram: boolean }> => {
  const subjects = await relationshipsWithLots(ctx, { lens: input.lens, legalEntityId: input.legalEntityId ?? null, unitId: input.unitId ?? null, on: input.from });
  const names = await namesOf(ctx, subjects.map(item => item.personId));
  const ids = subjects.map(item => item.relationshipId);
  const programmings = ids.length === 0
    ? []
    : await ctx.tx.select().from(timeOffVacationProgramming)
        .where(and(eq(timeOffVacationProgramming.organizationId, ctx.organization.id), inArray(timeOffVacationProgramming.relationshipId, ids), inArray(timeOffVacationProgramming.state, [...HOLDING_STATES])));
  const periods = await periodsOfMany(ctx, programmings.map(row => row.id));
  const away = await awayBetween(ctx, { relationshipIds: ids, from: input.from, to: input.to });
  const programmedAbsences = new Set([...periods.values()].flat().map(period => period.absenceId).filter((id): id is Id => id !== null));
  const rows: BoardRow[] = [];
  for (const subject of subjects) {
    const entityToday = subject.asOf;
    const own = programmings.filter(row => row.relationshipId === subject.relationshipId);
    rows.push({
      relationshipId: subject.relationshipId,
      personId: subject.personId,
      personName: names.get(subject.personId) ?? null,
      legalEntityId: subject.legalEntityId,
      lots: await lotViews(ctx, { relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId, asOf: entityToday, programmings: own, visible: subject.lots }),
      periods: own.flatMap(row => (periods.get(row.id) ?? [])
        .filter(period => LocalDate.compare(period.endsOn, input.from) >= 0 && LocalDate.compare(period.startsOn, input.to) <= 0)
        .map(period => ({ ...period, programmingId: row.id, state: row.state, lotId: row.lotId }))),
      otherAbsences: (away.get(subject.relationshipId) ?? [])
        .filter(entry => !programmedAbsences.has(entry.absenceId))
        .map(entry => ({ from: entry.from, to: entry.to })),
    });
  }
  rows.sort((a, b) => (a.personName ?? '').localeCompare(b.personName ?? ''));
  return { from: input.from, to: input.to, rows, canProgram: ctx.can('huvela.time_off.program') };
});

// ---------------------------------------------------------------------------------------------
// Live checks

export interface PreviewInput {
  readonly relationshipId: Id;
  readonly lotId: Id;
  readonly door: 'proposal' | 'employer';
  readonly periods: readonly { readonly startsOn: LocalDate; readonly endsOn: LocalDate }[];
  readonly soldDays?: number;
  readonly noticeOn?: LocalDate | null;
  readonly student?: StudentFacts | null;
  readonly lens: Lens;
}

export const previewProgramming = defineQuery('time-off.previewProgramming', async (ctx, input: PreviewInput): Promise<ProgrammingReview> => {
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw notFound('employment_relationship');
  const decidedOn = await todayFor(ctx, employment.legalEntityId);
  const relationship = await relationshipFacts(ctx, input.relationshipId, decidedOn);
  await authorizeAbout(ctx, { capability: LENS_CAPABILITY[input.lens], relationship, ...(input.lens === 'self' ? { selfOnly: true } : {}) });
  return reviewPlacement(ctx, relationship, decidedOn, input);
});

/**
 * The demo's preview of an employer placement, whose loader holds no Grant: the same review, with
 * the loader's authority. For `server/areas/time-off/pack-br/demo.ts` only.
 */
export async function seedPreview(ctx: OperationContext, input: Omit<PreviewInput, 'lens' | 'door'>): Promise<ProgrammingReview> {
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw notFound('employment_relationship');
  const decidedOn = await todayFor(ctx, employment.legalEntityId);
  const relationship = await relationshipFacts(ctx, input.relationshipId, decidedOn);
  return reviewPlacement(ctx, relationship, decidedOn, { ...input, door: 'employer' });
}

async function reviewPlacement(ctx: OperationContext, relationship: RelationshipFacts, decidedOn: LocalDate, input: Omit<PreviewInput, 'lens'>): Promise<ProgrammingReview> {
  const rules = await vacationRulesFor(ctx, relationship.legalEntityId, decidedOn);
  if (!rules) return { status: 'unsupported', reasonKey: 'huvela.time_off_programming.errors.regime_unsupported' };
  const lot = await lotOf(ctx, { relationshipId: relationship.id, lotId: input.lotId, asOf: decidedOn });
  return rules.review(await checkInput(ctx, {
    relationship,
    regimeCode: lot.regimeCode,
    door: input.door,
    decidedOn,
    lot,
    programmingId: null,
    ownHeld: 0,
    periods: input.periods,
    soldDays: input.soldDays ?? 0,
    soldRequestedOn: input.door === 'proposal' ? decidedOn : null,
    noticeOn: input.noticeOn ?? decidedOn,
    student: input.student ?? null,
  }));
}
