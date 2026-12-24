/**
 * The results as the three lenses read them: the worker (`huvela.self.use`, own days only), the
 * manager (`huvela.team.use`, current reports) and the time specialist (`huvela.time.view`, the
 * Grant's population). Every read goes through the access kernel; the reads never write.
 *
 * - `myDays`, `myDay`, `reportDay`, `dayResult`, `myStatement`, `reportStatement`: days of a range,
 *   stored or, where a dirty mark covers them or no row exists yet, computed in memory and flagged
 *   `fresh: 'computed'`.
 * - `myAttention`, `teamAttention`, `exceptions`: the worklists, plain indexed queries over the
 *   stored rows (`attention`, `blocking`), without the findings an acknowledgement holds for.
 * - `teamBoard`: the manager's current reports today: inferred presence (in, on break, out, not
 *   expected, unknown) with the time of the last mark, today's expectation and the attention count.
 *   A missing punch never establishes absence: a person with no marks is `unknown`.
 * - `acknowledgeFindings`: the stored acknowledgement of findings, keyed by the finding and the
 *   cause it saw, by the manager of a current report (`huvela.time.acknowledge`) or a time
 *   specialist (`huvela.time.treat`). It never removes a quantity that is owed. A finding that
 *   blocks closing is refused, except "no absence" for a day without marks.
 */
import { and, desc, eq, gt, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { accessContext, authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Instant, LocalDate } from '../../../kernel/time';
import { relationshipKind } from '../../people';
import { readAboutRelationships } from '../arrangements/access';
import type { ExpectedDay } from '../arrangements/domain/expected';
import { worktimeToday } from '../arrangements/kinds';
import { type ComputedDay, computeResults } from './compute';
import { readResultSettings } from './settings';
import type { DayContent, Finding, Manifest, Quantities } from './domain/types';
import { refuse } from './errors';
import { worktimeDayResult, worktimeDirtyMark, worktimeFindingAck, worktimePeriodResult } from './schema';

export const LENSES = ['me', 'team', 'time'] as const;
export type Lens = (typeof LENSES)[number];

/** The area's own capability for a manager's acknowledgement of a report's findings. */
export const ACKNOWLEDGE_CAPABILITY = 'huvela.time.acknowledge';
/** The capability a time specialist acknowledges findings under, through a Grant. */
export const TREAT_CAPABILITY = 'huvela.time.treat';
/** The one blocking finding an acknowledgement settles: "no absence" for a day without marks. */
export const NO_ABSENCE_FINDING = 'no_marks_expected_day';

const CAPABILITY: Readonly<Record<Lens, PermissionCode>> = {
  me: 'huvela.self.use',
  team: 'huvela.team.use',
  time: 'huvela.time.view',
};

/** The longest range a lens returns at once. */
export const MAX_LENS_DAYS = 62;

export interface FindingView extends Finding {
  readonly acknowledged: boolean;
  /** Whether the viewer's lens may acknowledge it (a manager or a time specialist; never the worker). */
  readonly acknowledgeable: boolean;
}

export interface DayView {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly date: LocalDate;
  /** `stored`: the current Day Result; `computed`: an input changed, or nothing was stored yet, and the day was computed for this read. */
  readonly fresh: 'stored' | 'computed';
  readonly revision: number | null;
  /** The Expected Day, when the day was computed for the read (a single day always is). */
  readonly expected: ExpectedDay | null;
  readonly zone: DayContent['zone'];
  readonly window: DayContent['window'];
  readonly marks: DayContent['marks'];
  readonly derivedMarks: DayContent['derivedMarks'];
  readonly orphans: DayContent['orphans'];
  readonly slices: DayContent['slices'];
  readonly quantities: Quantities;
  readonly findings: readonly FindingView[];
  readonly completeness: DayContent['completeness'];
  readonly state: DayContent['state'];
  readonly manifest: Pick<Manifest, 'pack' | 'algorithm' | 'parameters'>;
}

function checkRange(from: LocalDate, to: LocalDate): void {
  const days = LocalDate.daysBetween(from, to);
  if (days < 0) throw refuse('invalid_input', 'range_order', ['to']);
  if (days >= MAX_LENS_DAYS) throw refuse('invalid_input', 'range_too_long', ['to'], { max: MAX_LENS_DAYS });
}

const ackKey = (relationshipId: Id, date: LocalDate, item: { kind: string; anchor: string; fingerprint: string }) =>
  `${relationshipId}:${date}:${item.kind}:${item.anchor}:${item.fingerprint}`;

/** The acknowledgements holding (not voided) for findings of these relationships over a range. */
async function acknowledgements(ctx: OperationContext, relationshipIds: readonly Id[], from: LocalDate, to: LocalDate): Promise<Set<string>> {
  if (relationshipIds.length === 0) return new Set();
  const rows = await ctx.tx.select({
    relationshipId: worktimeFindingAck.relationshipId,
    kind: worktimeFindingAck.kind,
    day: worktimeFindingAck.operationalDay,
    anchor: worktimeFindingAck.anchor,
    fingerprint: worktimeFindingAck.fingerprint,
  }).from(worktimeFindingAck).where(and(
    eq(worktimeFindingAck.organizationId, ctx.organization.id),
    inArray(worktimeFindingAck.relationshipId, [...relationshipIds]),
    gte(worktimeFindingAck.operationalDay, from),
    lte(worktimeFindingAck.operationalDay, to),
    isNull(worktimeFindingAck.voidedAt),
  ));
  return new Set(rows.map(row => ackKey(row.relationshipId, row.day, row)));
}

/** Whether a finding can be acknowledged at all: a warning, one that needs treatment, or "no absence". */
export function acknowledgeableKind(finding: Pick<Finding, 'kind' | 'severity'>): boolean {
  if (finding.kind === NO_ABSENCE_FINDING) return true;
  return finding.severity === 'warning' || finding.severity === 'needs_treatment';
}

const withAcks = (lens: Lens, relationshipId: Id, date: LocalDate, findings: readonly Finding[], acks: ReadonlySet<string>): FindingView[] =>
  findings.map(item => ({ ...item, acknowledged: acks.has(ackKey(relationshipId, date, item)), acknowledgeable: lens !== 'me' && acknowledgeableKind(item) }));

function viewOfComputed(lens: Lens, day: ComputedDay, acks: ReadonlySet<string>): DayView {
  return {
    relationshipId: day.relationshipId,
    personId: day.personId,
    date: day.date,
    fresh: 'computed',
    revision: null,
    expected: day.expected,
    zone: day.content.zone,
    window: day.content.window,
    marks: day.content.marks,
    derivedMarks: day.content.derivedMarks,
    orphans: day.content.orphans,
    slices: day.content.slices,
    quantities: day.content.quantities,
    findings: withAcks(lens, day.relationshipId, day.date, day.content.findings, acks),
    completeness: day.content.completeness,
    state: day.content.state,
    manifest: { pack: day.manifest.pack, algorithm: day.manifest.algorithm, parameters: day.manifest.parameters },
  };
}

/**
 * The days of relationships over a range: the stored current rows, and in memory the relationships
 * a dirty mark covers or that miss a day (never later than today). `withExpected` computes every
 * day, so that each carries its Expected Day. The caller has already decided access.
 */
async function daysOf(ctx: OperationContext, lens: Lens, relationshipIds: readonly Id[], from: LocalDate, to: LocalDate, withExpected = false): Promise<Map<Id, DayView[]>> {
  const out = new Map<Id, DayView[]>();
  if (relationshipIds.length === 0) return out;
  const last = LocalDate.min(to, worktimeToday(ctx));
  if (LocalDate.compare(from, last) > 0) return out;
  const stored = await ctx.tx.select().from(worktimeDayResult).where(and(
    eq(worktimeDayResult.organizationId, ctx.organization.id),
    inArray(worktimeDayResult.relationshipId, [...relationshipIds]),
    eq(worktimeDayResult.isCurrent, true),
    gte(worktimeDayResult.operationalDay, from),
    lte(worktimeDayResult.operationalDay, last),
  ));
  const dirty = await ctx.tx.select({ relationshipId: worktimeDirtyMark.relationshipId }).from(worktimeDirtyMark).where(and(
    eq(worktimeDirtyMark.organizationId, ctx.organization.id),
    inArray(worktimeDirtyMark.relationshipId, [...relationshipIds]),
    lte(worktimeDirtyMark.dateFrom, last),
    gte(worktimeDirtyMark.dateTo, from),
  ));
  const days = LocalDate.daysBetween(from, last) + 1;
  const complete = new Map<Id, number>();
  for (const row of stored) complete.set(row.relationshipId, (complete.get(row.relationshipId) ?? 0) + 1);
  const pinned = new Set(stored.filter(row => row.sheetId !== null).map(row => `${row.relationshipId}:${row.operationalDay}`));
  const { version } = await readResultSettings(ctx);
  const now = Instant.toEpochMilliseconds(ctx.clock.now());
  const changed = stored.filter(row => row.sheetId === null && ((row.manifest.resultSettingsVersion ?? 0) !== version
    || (row.content.completeness === 'provisional' && now >= (row.content.acquisitionEndsAt ?? 0))));
  const stale = new Set(withExpected
    ? relationshipIds
    : [...dirty.map(row => row.relationshipId), ...changed.map(row => row.relationshipId), ...relationshipIds.filter(id => (complete.get(id) ?? 0) < days)]);
  const acks = await acknowledgements(ctx, relationshipIds, from, last);
  const push = (view: DayView) => out.set(view.relationshipId, [...(out.get(view.relationshipId) ?? []), view]);
  const computed = stale.size > 0 ? await computeResults(ctx, { relationshipIds: [...stale], from, to: last }) : { days: [], weeks: [] };
  // A day a closing pinned is read as stored, even when computing would now give something else.
  for (const day of computed.days) {
    if (!pinned.has(`${day.relationshipId}:${day.date}`)) push(viewOfComputed(lens, day, acks));
  }
  for (const row of stored) {
    if (stale.has(row.relationshipId) && !pinned.has(`${row.relationshipId}:${row.operationalDay}`)) continue;
    push({
      relationshipId: row.relationshipId,
      personId: row.personId,
      date: row.operationalDay,
      fresh: 'stored',
      revision: row.revision,
      expected: null,
      zone: row.content.zone,
      window: row.content.window,
      marks: row.content.marks,
      derivedMarks: row.content.derivedMarks,
      orphans: row.content.orphans,
      slices: row.content.slices,
      quantities: row.content.quantities,
      findings: withAcks(lens, row.relationshipId, row.operationalDay, row.content.findings, acks),
      completeness: row.completeness,
      state: row.state,
      manifest: { pack: row.manifest.pack, algorithm: row.manifest.algorithm, parameters: row.manifest.parameters },
    });
  }
  for (const list of out.values()) list.sort((a, b) => LocalDate.compare(a.date, b.date));
  return out;
}

interface Subject {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

/** The relationships a lens may ask about: the viewer's own, the viewer's current reports, or the ones asked (time). */
async function subjectsOf(ctx: OperationContext, lens: Lens, relationshipIds: readonly Id[] | null): Promise<Subject[]> {
  const access = await accessContext(ctx);
  let ids: readonly Id[];
  if (lens === 'me') ids = access.relationshipIds;
  else if (lens === 'team') {
    const reports = new Set<Id>();
    for (const manager of access.relationshipIds) {
      for (const id of await people(ctx).reports(ctx, { managerRelationshipId: manager, on: access.today, depth: 1 })) reports.add(id);
    }
    ids = [...reports];
  }
  else ids = relationshipIds ?? [];
  if (relationshipIds) ids = ids.filter(id => relationshipIds.includes(id));
  const out: Subject[] = [];
  for (const id of new Set(ids)) {
    const facts = await people(ctx).employment(ctx, { relationshipId: id });
    if (facts) out.push({ id, personId: facts.personId, legalEntityId: facts.legalEntityId });
  }
  return out;
}

/** The days of a range through a lens, access applied: a relationship the viewer may not read about is left out. */
async function lensDays(ctx: OperationContext, lens: Lens, relationshipIds: readonly Id[] | null, from: LocalDate, to: LocalDate, withExpected = false): Promise<Map<Id, DayView[]>> {
  checkRange(from, to);
  const subjects = await subjectsOf(ctx, lens, relationshipIds);
  const read = await readAboutRelationships<{ days: DayView[] }>(ctx, {
    capability: CAPABILITY[lens],
    subjects,
    fields: { days: ['time'] },
    async load(ids) {
      const found = await daysOf(ctx, lens, ids, from, to, withExpected);
      return new Map(ids.map(id => [id, { days: found.get(id) ?? [] }]));
    },
  });
  return new Map([...read].flatMap(([id, value]) => (value.days ? [[id, value.days] as const] : [])));
}

/**
 * One day of one relationship through a lens, with its Expected Day. A relationship the viewer may
 * not read is `not_found`, the same as one that does not exist (a screen never shows an empty day
 * for it).
 */
async function oneDay(ctx: OperationContext, lens: Lens, relationshipId: Id | null, date: LocalDate): Promise<DayView> {
  const days = await lensDays(ctx, lens, relationshipId ? [relationshipId] : null, date, date, true);
  const found = [...days.values()].flat()[0];
  if (!found) throw refuse('not_found', 'relationship_not_found', relationshipId ? ['relationshipId'] : null);
  return found;
}

export interface MyDaysView {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly relationships: readonly { readonly relationshipId: Id; readonly days: readonly DayView[] }[];
}

/** The worker's own days (default: the last fourteen days up to today). */
export const myDays = defineQuery('worktime.myDays', async (ctx, input: { from?: LocalDate; to?: LocalDate }): Promise<MyDaysView> => {
  const to = input.to ?? worktimeToday(ctx);
  const from = input.from ?? LocalDate.addDays(to, -13);
  const days = await lensDays(ctx, 'me', null, from, to);
  return { from, to, relationships: [...days].map(([relationshipId, list]) => ({ relationshipId, days: list })) };
});

/** One of the worker's own days (of `relationshipId` when they have two). */
export const myDay = defineQuery('worktime.myDay', async (ctx, input: { date: LocalDate; relationshipId?: Id | null }): Promise<DayView> =>
  oneDay(ctx, 'me', input.relationshipId ?? null, input.date));

/** One day of a current report, for their manager. */
export const reportDay = defineQuery('worktime.reportDay', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<DayView> =>
  oneDay(ctx, 'team', input.relationshipId, input.date));

/** One day of one relationship, for a time specialist (and the stable read other groups bind to, `dayResult` of the log). */
export const dayResult = defineQuery('worktime.dayResult', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<DayView> =>
  oneDay(ctx, 'time', input.relationshipId, input.date));

export interface AttentionRow {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string | null;
  readonly date: LocalDate;
  /** Open findings that block closing. */
  readonly blocking: number;
  /** Open findings that need someone (blocking or needing treatment). */
  readonly attention: number;
  /** The findings no acknowledgement holds for, worst first (info left out). */
  readonly findings: readonly FindingView[];
}

const SEVERITY_RANK: Readonly<Record<Finding['severity'], number>> = { blocks_closing: 0, needs_treatment: 1, warning: 2, info: 3 };

/** Rows of the worklists: stored days that need someone, through the access kernel. */
async function attentionRows(ctx: OperationContext, input: {
  lens: Lens;
  relationshipIds: readonly Id[] | null;
  from: LocalDate;
  to: LocalDate;
  legalEntityId?: Id | null;
  kinds?: readonly string[] | null;
  limit: number;
}): Promise<AttentionRow[]> {
  if (input.relationshipIds && input.relationshipIds.length === 0) return [];
  const rows = await readWithAccess<{ id: Id; relationshipId: Id; personId: Id; operationalDay: LocalDate; content: DayContent }>(ctx, {
    capability: CAPABILITY[input.lens],
    subjectKind: relationshipKind,
    subject: { person: worktimeDayResult.personId, relationship: worktimeDayResult.relationshipId, legalEntity: worktimeDayResult.legalEntityId },
    tables: worktimeDayResult,
    async query({ where, select }) {
      return ctx.tx.select({
        id: worktimeDayResult.id,
        relationshipId: worktimeDayResult.relationshipId,
        personId: worktimeDayResult.personId,
        operationalDay: worktimeDayResult.operationalDay,
        content: worktimeDayResult.content,
        ...select,
      }).from(worktimeDayResult).where(and(
        eq(worktimeDayResult.organizationId, ctx.organization.id),
        eq(worktimeDayResult.isCurrent, true),
        gte(worktimeDayResult.operationalDay, input.from),
        lte(worktimeDayResult.operationalDay, input.to),
        or(gt(worktimeDayResult.attention, 0), gt(worktimeDayResult.blocking, 0)),
        ...(input.relationshipIds ? [inArray(worktimeDayResult.relationshipId, [...input.relationshipIds])] : []),
        ...(input.legalEntityId ? [eq(worktimeDayResult.legalEntityId, input.legalEntityId)] : []),
        where,
      )).orderBy(desc(worktimeDayResult.operationalDay)).limit(input.limit);
    },
  });
  const ids = [...new Set(rows.flatMap(row => (row.relationshipId ? [row.relationshipId] : [])))];
  const acks = await acknowledgements(ctx, ids, input.from, input.to);
  const personIds = [...new Set(rows.flatMap(row => (row.personId ? [row.personId] : [])))];
  const names = input.lens === 'me' ? new Map<Id, string>() : await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' });
  return rows.flatMap((row) => {
    if (!row.content || !row.relationshipId || !row.operationalDay || !row.personId) return [];
    const findings = withAcks(input.lens, row.relationshipId, row.operationalDay, row.content.findings, acks)
      .filter(item => item.severity !== 'info' && !item.acknowledged)
      .filter(item => !input.kinds || input.kinds.length === 0 || input.kinds.includes(item.kind))
      .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
    if (findings.length === 0) return [];
    return [{
      relationshipId: row.relationshipId,
      personId: row.personId,
      name: names.get(row.personId) ?? null,
      date: row.operationalDay,
      blocking: findings.filter(item => item.severity === 'blocks_closing').length,
      attention: findings.filter(item => item.severity === 'blocks_closing' || item.severity === 'needs_treatment').length,
      findings,
    }];
  });
}

const windowOf = (ctx: OperationContext, from?: LocalDate | null, to?: LocalDate | null) => {
  const end = to ?? worktimeToday(ctx);
  const start = from ?? LocalDate.addDays(end, -(MAX_LENS_DAYS - 1));
  checkRange(start, end);
  return { from: start, to: end };
};

/** The worker's days that need attention ("3 of your days need attention"). */
export const myAttention = defineQuery('worktime.myAttention', async (ctx, input: { from?: LocalDate | null; to?: LocalDate | null }): Promise<readonly AttentionRow[]> => {
  const access = await accessContext(ctx);
  return attentionRows(ctx, { lens: 'me', relationshipIds: access.relationshipIds, ...windowOf(ctx, input.from, input.to), limit: 200 });
});

/** The manager's current reports' days that need attention. */
export const teamAttention = defineQuery('worktime.teamAttention', async (ctx, input: { from?: LocalDate | null; to?: LocalDate | null; kinds?: readonly string[] | null }): Promise<readonly AttentionRow[]> => {
  const reports = (await subjectsOf(ctx, 'team', null)).map(item => item.id);
  return attentionRows(ctx, { lens: 'team', relationshipIds: reports, ...windowOf(ctx, input.from, input.to), kinds: input.kinds ?? null, limit: 500 });
});

/** Findings across the specialist's population (`/huvela/time/exceptions`). */
export const exceptions = defineQuery('worktime.exceptions', async (ctx, input: { from?: LocalDate | null; to?: LocalDate | null; legalEntityId?: Id | null; kinds?: readonly string[] | null }): Promise<readonly AttentionRow[]> =>
  attentionRows(ctx, { lens: 'time', relationshipIds: null, ...windowOf(ctx, input.from, input.to), legalEntityId: input.legalEntityId ?? null, kinds: input.kinds ?? null, limit: 1000 }));

export const PRESENCE = ['in', 'on_break', 'out', 'not_expected', 'unknown'] as const;
export type Presence = (typeof PRESENCE)[number];

export interface BoardRow {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string | null;
  readonly presence: Presence;
  /** The last mark today, for freshness. */
  readonly lastMarkAt: Instant | null;
  readonly zone: string | null;
  readonly expectedKind: ExpectedDay['kind'] | null;
  readonly expectedState: ExpectedDay['state'] | null;
  readonly expectedFrom: Instant | null;
  readonly expectedTo: Instant | null;
  readonly lateSeconds: number;
  /** Days of the last two months that need attention. */
  readonly attention: number;
  /** Today's warnings no acknowledgement holds for. */
  readonly alerts: readonly string[];
}

export interface TeamBoardView {
  readonly date: LocalDate;
  /** `false` when the viewer manages nobody today: the page says so instead of an empty board. */
  readonly managesAnyone: boolean;
  readonly rows: readonly BoardRow[];
}

/** Inferred presence from today's marks and expectation; a missing mark is never an absence. */
export function presenceOf(day: Pick<DayView, 'marks' | 'expected'>, now: Instant): Presence {
  const marks = day.marks.length;
  if (marks % 2 === 1) return 'in';
  const work = day.expected?.segments.filter(segment => segment.kind === 'work') ?? [];
  if (marks > 0) return work.some(segment => Instant.isAfter(segment.to, now)) ? 'on_break' : 'out';
  if (day.expected?.state === 'known' && day.expected.kind !== 'work' && !day.expected.holidayWorkExpected) return 'not_expected';
  return 'unknown';
}

/** The manager's board for today. Teammates never see it. */
export const teamBoard = defineQuery('worktime.teamBoard', async (ctx, input: { date?: LocalDate | null }): Promise<TeamBoardView> => {
  const date = input.date ?? worktimeToday(ctx);
  const subjects = await subjectsOf(ctx, 'team', null);
  if (subjects.length === 0) return { date, managesAnyone: false, rows: [] };
  const days = await lensDays(ctx, 'team', subjects.map(item => item.id), date, date, true);
  const allowed = subjects.filter(item => days.has(item.id));
  const attention = await attentionRows(ctx, { lens: 'team', relationshipIds: allowed.map(item => item.id), from: LocalDate.addDays(date, -(MAX_LENS_DAYS - 1)), to: date, limit: 1000 });
  const counts = new Map<Id, number>();
  for (const row of attention) counts.set(row.relationshipId, (counts.get(row.relationshipId) ?? 0) + 1);
  const names = await people(ctx).displayNames(ctx, { personIds: allowed.map(item => item.personId), purpose: 'everyday' });
  const now = ctx.clock.now();
  const rows: BoardRow[] = allowed.map((subject) => {
    const day = days.get(subject.id)?.[0] ?? null;
    const work = day?.expected?.segments.filter(segment => segment.kind === 'work') ?? [];
    return {
      relationshipId: subject.id,
      personId: subject.personId,
      name: names.get(subject.personId) ?? null,
      presence: day ? presenceOf(day, now) : 'unknown',
      lastMarkAt: day?.marks.at(-1)?.at ?? null,
      zone: day?.expected?.zone ?? null,
      expectedKind: day?.expected?.kind ?? null,
      expectedState: day?.expected?.state ?? null,
      expectedFrom: work[0]?.from ?? null,
      expectedTo: work.at(-1)?.to ?? null,
      lateSeconds: day?.quantities.late ?? 0,
      attention: counts.get(subject.id) ?? 0,
      alerts: (day?.findings ?? []).filter(item => item.severity === 'warning' && !item.acknowledged).map(item => item.kind),
    };
  });
  rows.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
  return { date, managesAnyone: true, rows };
});

export interface StatementWeek {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly quantities: Readonly<Record<string, number>>;
  readonly findings: readonly Finding[];
}

export interface StatementView {
  readonly relationshipId: Id;
  readonly month: string;
  readonly from: LocalDate;
  readonly to: LocalDate;
  /** Always `true` here: the issued statement is a Document version of the closing group. */
  readonly provisional: true;
  readonly days: readonly DayView[];
  readonly weeks: readonly StatementWeek[];
  readonly totals: Readonly<Record<string, number>>;
}

/** The weekly quantities a statement adds to the days' totals. */
const PERIOD_TOTALS = ['overtime_weekly', 'deficit_weekly', 'weekly_rest_lost_days'];

async function statementOf(ctx: OperationContext, lens: Lens, relationshipId: Id | null, month: string): Promise<StatementView> {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) throw refuse('invalid_input', 'month_format', ['month']);
  const from = LocalDate.parse(`${month}-01`);
  const to = LocalDate.endOfMonth(from);
  const days = await lensDays(ctx, lens, relationshipId ? [relationshipId] : null, from, to);
  const entry = [...days][0];
  if (!entry) throw refuse('not_found', 'relationship_not_found', relationshipId ? ['relationshipId'] : null);
  const [id, list] = entry;
  const weekRows = await ctx.tx.select({ from: worktimePeriodResult.periodFrom, to: worktimePeriodResult.periodTo, quantities: worktimePeriodResult.quantities, findings: worktimePeriodResult.findings })
    .from(worktimePeriodResult)
    .where(and(
      eq(worktimePeriodResult.organizationId, ctx.organization.id),
      eq(worktimePeriodResult.relationshipId, id),
      eq(worktimePeriodResult.kind, 'week'),
      eq(worktimePeriodResult.isCurrent, true),
      lte(worktimePeriodResult.periodFrom, to),
      gte(worktimePeriodResult.periodTo, from),
    ));
  const totals: Record<string, number> = {};
  for (const day of list) {
    for (const [key, value] of Object.entries(day.quantities)) totals[key] = (totals[key] ?? 0) + (value ?? 0);
  }
  for (const week of weekRows) {
    for (const [key, value] of Object.entries(week.quantities)) {
      if (PERIOD_TOTALS.includes(key)) totals[key] = (totals[key] ?? 0) + value;
    }
  }
  return { relationshipId: id, month, from, to, provisional: true, days: list, weeks: weekRows, totals };
}

/** The worker's provisional Time Statement of a calendar month: any month, whatever the period cycle. */
export const myStatement = defineQuery('worktime.myStatement', async (ctx, input: { month: string; relationshipId?: Id | null }): Promise<StatementView> =>
  statementOf(ctx, 'me', input.relationshipId ?? null, input.month));

/** A current report's provisional Time Statement of a calendar month, for their manager. */
export const reportStatement = defineQuery('worktime.reportStatement', async (ctx, input: { relationshipId: Id; month: string }): Promise<StatementView> =>
  statementOf(ctx, 'team', input.relationshipId, input.month));

/** A finding to acknowledge: its key and the cause fingerprint the person saw. */
export interface AcknowledgeItem {
  readonly date: LocalDate;
  readonly kind: string;
  readonly anchor: string;
  readonly fingerprint: string;
}

/**
 * Records acknowledgements of findings of one relationship: the manager over a current report
 * (`lens: 'team'`, the area's code `huvela.time.acknowledge`) or a time specialist (`lens: 'time'`,
 * `huvela.time.treat` through a Grant). Accepted: warnings, findings that need treatment and, as
 * "no absence", a day without marks. Refused: any other finding that blocks closing (it is resolved
 * by its own path) and a finding that changed since it was shown. The acknowledgement holds while
 * the cause fingerprint matches.
 */
export const acknowledgeFindings = defineCommand('worktime.acknowledgeFindings', async (ctx, input: { lens: 'team' | 'time'; relationshipId: Id; items: readonly AcknowledgeItem[]; note?: string | null }): Promise<{ acknowledged: number }> => {
  if (input.items.length === 0) throw refuse('invalid_input', 'nothing_to_acknowledge', ['items']);
  const facts = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!facts) throw refuse('not_found', 'relationship_not_found', ['relationshipId']);
  await authorize(ctx, {
    capability: input.lens === 'team' ? ACKNOWLEDGE_CAPABILITY : TREAT_CAPABILITY,
    subject: { personId: facts.personId, relationshipId: input.relationshipId, legalEntityId: facts.legalEntityId },
    classes: ['time'],
  });
  return writeAcknowledgements(ctx, input, facts);
});

async function writeAcknowledgements(ctx: CommandContext, input: { relationshipId: Id; items: readonly AcknowledgeItem[]; note?: string | null }, facts: { personId: Id; legalEntityId: Id }): Promise<{ acknowledged: number }> {
  const note = input.note?.trim().slice(0, 1000) || null;
  const dates = input.items.map(item => item.date);
  const from = dates.reduce((a, b) => LocalDate.min(a, b));
  const to = dates.reduce((a, b) => LocalDate.max(a, b));
  checkRange(from, to);
  const days = (await daysOf(ctx, 'time', [input.relationshipId], from, to)).get(input.relationshipId) ?? [];
  const now = ctx.clock.now();
  const by = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? ctx.actor.principalId;
  let acknowledged = 0;
  for (const item of input.items) {
    const day = days.find(entry => entry.date === item.date);
    const found = day?.findings.find(entry => entry.kind === item.kind && entry.anchor === item.anchor && entry.fingerprint === item.fingerprint);
    if (!day || !found) throw refuse('domain_rule_violated', 'finding_changed', ['items'], { kind: item.kind, date: item.date });
    if (!acknowledgeableKind(found)) throw refuse('domain_rule_violated', 'finding_not_acknowledgeable', ['items'], { kind: item.kind });
    if (found.acknowledged) continue;
    const values = { note, acknowledgedBy: by, acknowledgedAt: now, resultRevision: day.revision, voidedAt: null };
    await ctx.tx.insert(worktimeFindingAck).values({
      id: newId(),
      organizationId: ctx.organization.id,
      relationshipId: input.relationshipId,
      personId: facts.personId,
      legalEntityId: facts.legalEntityId,
      kind: item.kind,
      operationalDay: item.date,
      anchor: item.anchor,
      fingerprint: item.fingerprint,
      ...values,
    }).onConflictDoUpdate({
      target: [worktimeFindingAck.organizationId, worktimeFindingAck.relationshipId, worktimeFindingAck.kind, worktimeFindingAck.operationalDay, worktimeFindingAck.anchor, worktimeFindingAck.fingerprint],
      set: values,
    });
    acknowledged += 1;
  }
  await recordAuditEvent(ctx, {
    action: 'worktime.findings.acknowledged',
    subject: { kind: relationshipKind, id: input.relationshipId, personId: facts.personId, legalEntityId: facts.legalEntityId, employmentRelationshipId: input.relationshipId },
    ...(note ? { reason: note } : {}),
  });
  return { acknowledged };
}

export interface AttendanceFinding extends AcknowledgeItem {
  readonly relationshipId: Id;
  readonly revision: string;
}

/** Internal-area hand-off. Time off applies its own population and write authorization. */
export async function attendanceFindings(ctx: OperationContext, input: { legalEntityIds: readonly Id[]; relationshipId?: Id; from: LocalDate; to: LocalDate }): Promise<readonly AttendanceFinding[]> {
  checkRange(input.from, input.to);
  const ids = input.relationshipId
    ? [input.relationshipId]
    : (await ctx.tx.selectDistinct({ id: worktimeDayResult.relationshipId })
        .from(worktimeDayResult).where(and(eq(worktimeDayResult.organizationId, ctx.organization.id),
          gte(worktimeDayResult.operationalDay, input.from), lte(worktimeDayResult.operationalDay, input.to),
          ...(input.legalEntityIds.length ? [inArray(worktimeDayResult.legalEntityId, [...input.legalEntityIds])] : [])))).map(row => row.id);
  const days = await daysOf(ctx, 'time', ids, input.from, input.to);
  return [...days.values()].flatMap(items => items.flatMap(day => day.completeness !== 'settled'
    ? []
    : day.findings
        .filter(finding => finding.kind === NO_ABSENCE_FINDING && !finding.acknowledged)
        .map(({ kind, anchor, fingerprint }) => ({ relationshipId: day.relationshipId, date: day.date, kind, anchor, fingerprint, revision: fingerprint }))));
}

export async function acknowledgeAttendanceGap(ctx: CommandContext, input: { finding: AttendanceFinding; note: string | null }): Promise<void> {
  const { finding } = input;
  const facts = await people(ctx).employment(ctx, { relationshipId: finding.relationshipId });
  if (!facts || finding.kind !== NO_ABSENCE_FINDING) throw refuse('domain_rule_violated', 'finding_changed', ['items']);
  await writeAcknowledgements(ctx, { relationshipId: finding.relationshipId, items: [finding], note: input.note }, facts);
}

/** Settled worked seconds for the entitlement work-pattern port. */
export async function attendanceHours(ctx: OperationContext, input: { relationshipId: Id; from: LocalDate; to: LocalDate }): Promise<number | null> {
  const days = (await daysOf(ctx, 'time', [input.relationshipId], input.from, input.to)).get(input.relationshipId) ?? [];
  if (days.length !== LocalDate.daysBetween(input.from, input.to) + 1 || days.some(day => day.completeness !== 'settled' || day.state !== 'complete')) return null;
  return days.reduce((sum, day) => sum + (day.quantities.worked ?? 0), 0);
}
