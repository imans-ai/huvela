/**
 * What the `closing` group reads from and writes to the groups it depends on: the Working-time
 * Arrangement (`arrangements`) and the Day and Period Results (`results`). Every call into those
 * groups is in this one file, behind the shapes below.
 *
 * - `sheetDays(ctx, { relationshipIds, from, to })`: the days closing judges (gates, quantities,
 *   overtime): stored current Day Results, with missing or stale days computed in memory. Never
 *   later than today.
 * - `freezeSheet(ctx, sheet)`: inside `closeSheets`: stores what changed (`recompute`), pins every
 *   current Day Result of the sheet's days to the sheet (`sheet_id`: the results group never
 *   rewrites a pinned day; a later change is a Period Impact) and stores the sheet's Period Result
 *   (`kind: 'sheet'`) with daily quantities and the quantities of weeks ending in the sheet.
 * - `unfreezeSheet(ctx, sheet)`: inside a reopening: unpins the days and recomputes them.
 * - `trackedRelationships`: the relationships with an Arrangement in a Legal Entity over a range,
 *   the ones a Time Period opens sheets for (read from this area's own Timeline, because
 *   `relationshipsIn` lists the relationships in force on one date, not over a range).
 */
import { createHash } from 'node:crypto';
import { and, desc, eq, gt, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { worktimeToday } from '../arrangements';
import { worktimeArrangement } from '../arrangements/schema';
import { ACQUISITION_GRACE_SECONDS, computeResults, readResultSettings, recompute } from '../results';
import type { DayContent, Manifest } from '../results/domain/types';
import { worktimeDayResult, worktimeDirtyMark, worktimePeriodResult } from '../results/schema';
import type { ClosingDay } from './ports';
import type { FrozenOvertime, FrozenSheet } from './schema';
import type { SheetRow } from './shared';

export interface DayFinding {
  readonly kind: string;
  readonly severity: 'blocks_closing' | 'needs_treatment' | 'warning' | 'info';
}

/** One day as closing reads it. */
export interface DayFacts extends ClosingDay {
  readonly content: DayContent;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly completeness: 'provisional' | 'settled';
  readonly findings: readonly DayFinding[];
  readonly arrangementRowId: Id | null;
  /** The Rule Parameters the day's calculation resolved. */
  readonly parameterKeys: readonly string[];
}

const OVERTIME_KINDS = ['overtime_band_1', 'overtime_band_2', 'overtime_rest_day', 'overtime_holiday'] as const;
/** The weekly quantities a sheet adds to its days' totals (the `results` statement adds the same). */
const WEEKLY_KINDS = ['overtime_weekly', 'deficit_weekly', 'weekly_rest_lost_days'];

const ms = (text: string) => Date.parse(text);

/** The overtime of a day by kind, split by the night share its slices carry. */
export function overtimeOf(content: Pick<DayContent, 'quantities' | 'slices' | 'destinations'>): ClosingDay['overtime'] {
  const out: ClosingDay['overtime'][number][] = [];
  for (const kind of OVERTIME_KINDS) {
    const total = content.quantities[kind] ?? 0;
    if (total <= 0) continue;
    let night = 0;
    for (const slice of content.slices) {
      if (slice.tags.band === kind && slice.tags.night) night += Math.round((ms(slice.to) - ms(slice.from)) / 1000);
    }
    night = Math.min(night, total);
    const destination = content.destinations[kind] ?? 'pay';
    if (total - night > 0) out.push({ kind, seconds: total - night, night: false, destination });
    if (night > 0) out.push({ kind, seconds: night, night: true, destination });
  }
  return out;
}

function numbers(quantities: DayContent['quantities']): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(quantities)) {
    if (typeof value === 'number') out[key] = value;
  }
  return out;
}

function factsOf(input: { relationshipId: Id; personId: Id; legalEntityId: Id; day: LocalDate; resultId: Id | null; content: DayContent; manifest: Manifest }): DayFacts {
  return {
    content: input.content,
    relationshipId: input.relationshipId,
    personId: input.personId,
    legalEntityId: input.legalEntityId,
    day: input.day,
    resultId: input.resultId,
    quantities: numbers(input.content.quantities),
    overtime: overtimeOf(input.content),
    completeness: input.content.completeness,
    findings: input.content.findings.map(finding => ({ kind: finding.kind, severity: finding.severity })),
    arrangementRowId: input.manifest.arrangementRowId,
    parameterKeys: input.manifest.parameters.map(pin => pin.key),
  };
}

/**
 * The days of relationships over `[from, to]` (never later than today): stored current rows, and in
 * memory only the days a dirty mark covers or that have no stored result. A pinned day is read as
 * stored. The caller has decided access.
 */
export async function sheetDays(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }): Promise<DayFacts[]> {
  const ids = [...new Set(input.relationshipIds)];
  if (ids.length === 0) return [];
  const last = LocalDate.min(input.to, worktimeToday(ctx));
  if (LocalDate.compare(input.from, last) > 0) return [];
  const stored = await ctx.tx.select().from(worktimeDayResult).where(and(
    eq(worktimeDayResult.organizationId, ctx.organization.id),
    inArray(worktimeDayResult.relationshipId, ids),
    eq(worktimeDayResult.isCurrent, true),
    gte(worktimeDayResult.operationalDay, input.from),
    lte(worktimeDayResult.operationalDay, last),
  ));
  const dirty = await ctx.tx.select({ relationshipId: worktimeDirtyMark.relationshipId, from: worktimeDirtyMark.dateFrom, to: worktimeDirtyMark.dateTo }).from(worktimeDirtyMark).where(and(
    eq(worktimeDirtyMark.organizationId, ctx.organization.id),
    inArray(worktimeDirtyMark.relationshipId, ids),
    lte(worktimeDirtyMark.dateFrom, last),
    gte(worktimeDirtyMark.dateTo, input.from),
  ));
  const storedByDay = new Map(stored.map(row => [`${row.relationshipId}:${row.operationalDay}`, row]));
  const stale = new Map<Id, Set<LocalDate>>();
  const mark = (id: Id, day: LocalDate) => {
    if (storedByDay.get(`${id}:${day}`)?.sheetId) return;
    const days = stale.get(id) ?? new Set<LocalDate>();
    days.add(day);
    stale.set(id, days);
  };
  for (const row of dirty) {
    const end = LocalDate.min(last, row.to);
    for (let day = LocalDate.max(input.from, row.from); day <= end; day = LocalDate.addDays(day, 1)) mark(row.relationshipId, day);
  }
  const now = Instant.toEpochMilliseconds(ctx.clock.now());
  const { version } = await readResultSettings(ctx);
  for (let day = input.from; day <= last; day = LocalDate.addDays(day, 1)) {
    for (const id of ids) {
      const row = storedByDay.get(`${id}:${day}`);
      // A provisional result also becomes stale when its acquisition grace elapses, even without a write.
      if (!row || (row.manifest.resultSettingsVersion ?? 0) !== version || (row.content.completeness === 'provisional' && now >= (row.content.acquisitionEndsAt ?? Instant.toEpochMilliseconds(Instant.startOfDay(LocalDate.addDays(day, 1), TimeZone.parse(row.content.zone))) + ACQUISITION_GRACE_SECONDS * 1000))) mark(id, day);
    }
  }
  const out: DayFacts[] = [];
  if (stale.size > 0) {
    const computed = await computeResults(ctx, { relationshipIds: [...stale.keys()], from: input.from, to: last, onlyDays: stale });
    for (const day of computed.days) {
      out.push(factsOf({ relationshipId: day.relationshipId, personId: day.personId, legalEntityId: day.legalEntityId, day: day.date, resultId: null, content: day.content, manifest: day.manifest }));
    }
  }
  for (const row of stored) {
    if (stale.get(row.relationshipId)?.has(row.operationalDay)) continue;
    out.push(factsOf({ relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId, day: row.operationalDay, resultId: row.id, content: row.content, manifest: row.manifest }));
  }
  return out.sort((a, b) => a.relationshipId.localeCompare(b.relationshipId) || LocalDate.compare(a.day, b.day));
}

/** A completed legal week belongs to the sheet containing its last day, even if it began earlier. */
export async function weeklyQuantities(ctx: OperationContext, relationshipId: Id, from: LocalDate, to: LocalDate): Promise<{ quantities: Record<string, number>; hashes: string[]; from: LocalDate }> {
  const last = LocalDate.min(to, worktimeToday(ctx));
  if (last < from) return { quantities: {}, hashes: [], from };
  const computed = await computeResults(ctx, { relationshipIds: [relationshipId], from: LocalDate.addDays(from, -6), to: last });
  const weeks = computed.weeks.filter(week => week.to >= from);
  const quantities: Record<string, number> = {};
  for (const week of weeks) {
    for (const key of WEEKLY_KINDS) {
      const value = week.quantities[key] ?? 0;
      if (value !== 0) quantities[key] = (quantities[key] ?? 0) + value;
    }
  }
  return { quantities, hashes: weeks.map(week => week.inputsHash), from: LocalDate.min(weeks[0]?.from ?? from, from) };
}

/** Pins a sheet's results and returns what its closed version freezes, with the days it froze. */
export async function freezeSheet(ctx: CommandContext, sheet: SheetRow): Promise<{ frozen: Omit<FrozenSheet, 'bank'>; days: DayFacts[] }> {
  const range = { relationshipIds: [sheet.relationshipId], from: sheet.startsOn, to: sheet.endsOn };
  await recompute(ctx, range);
  await ctx.tx.update(worktimeDayResult).set({ sheetId: sheet.id }).where(and(
    eq(worktimeDayResult.organizationId, ctx.organization.id),
    eq(worktimeDayResult.relationshipId, sheet.relationshipId),
    eq(worktimeDayResult.isCurrent, true),
    gte(worktimeDayResult.operationalDay, sheet.startsOn),
    lte(worktimeDayResult.operationalDay, sheet.endsOn),
    isNull(worktimeDayResult.sheetId),
  ));
  const days = (await sheetDays(ctx, range)).filter(day => day.resultId !== null);
  const quantities: Record<string, number> = {};
  for (const day of days) {
    for (const [key, value] of Object.entries(day.quantities)) {
      if (value !== 0) quantities[key] = (quantities[key] ?? 0) + value;
    }
  }
  const weekly = await weeklyQuantities(ctx, sheet.relationshipId, sheet.startsOn, sheet.endsOn);
  for (const [key, value] of Object.entries(weekly.quantities)) quantities[key] = (quantities[key] ?? 0) + value;
  const overtime: FrozenOvertime[] = days.flatMap(day => day.overtime
    .filter(slice => slice.destination === 'pay')
    .map(slice => ({ day: day.day, kind: slice.kind, seconds: slice.seconds, night: slice.night, resultId: day.resultId })));
  const lastRow = days.length === 0
    ? null
    : (await ctx.tx.select({ manifest: worktimeDayResult.manifest, inputsHash: worktimeDayResult.inputsHash }).from(worktimeDayResult)
        .where(and(eq(worktimeDayResult.organizationId, ctx.organization.id), inArray(worktimeDayResult.id, days.map(day => day.resultId!))))
        .orderBy(desc(worktimeDayResult.operationalDay))
        .limit(1))[0] ?? null;
  let periodResultId: Id | null = null;
  if (lastRow) {
    const [previous] = await ctx.tx.select({ revision: worktimePeriodResult.revision }).from(worktimePeriodResult).where(and(
      eq(worktimePeriodResult.organizationId, ctx.organization.id),
      eq(worktimePeriodResult.relationshipId, sheet.relationshipId),
      eq(worktimePeriodResult.kind, 'sheet'),
      eq(worktimePeriodResult.periodFrom, sheet.startsOn),
    )).orderBy(desc(worktimePeriodResult.revision)).limit(1);
    periodResultId = newId();
    const inputsHash = `sha256:${createHash('sha256').update(JSON.stringify({ days: days.map(day => day.resultId), weeks: weekly.hashes, quantities })).digest('hex')}`;
    await ctx.tx.insert(worktimePeriodResult).values({
      id: periodResultId,
      organizationId: ctx.organization.id,
      relationshipId: sheet.relationshipId,
      personId: sheet.personId,
      legalEntityId: sheet.legalEntityId,
      kind: 'sheet',
      periodFrom: sheet.startsOn,
      periodTo: sheet.endsOn,
      sheetId: sheet.id,
      revision: (previous?.revision ?? 0) + 1,
      isCurrent: true,
      quantities,
      findings: [],
      manifest: lastRow.manifest,
      inputsHash,
      blocking: 0,
      attention: 0,
      computedAt: ctx.clock.now(),
    });
  }
  return {
    frozen: { dayResultIds: days.map(day => day.resultId!), periodResultId, periodQuantities: quantities, weeklyFrom: weekly.from, overtime },
    days,
  };
}

/** Unpins a reopened sheet's days and its Period Result, and recomputes the days at once. */
export async function unfreezeSheet(ctx: CommandContext, sheet: SheetRow): Promise<void> {
  await ctx.tx.update(worktimeDayResult).set({ sheetId: null }).where(and(eq(worktimeDayResult.organizationId, ctx.organization.id), eq(worktimeDayResult.sheetId, sheet.id)));
  await ctx.tx.update(worktimePeriodResult).set({ isCurrent: false }).where(and(eq(worktimePeriodResult.organizationId, ctx.organization.id), eq(worktimePeriodResult.sheetId, sheet.id), eq(worktimePeriodResult.kind, 'sheet')));
  await recompute(ctx, { relationshipIds: [sheet.relationshipId], from: sheet.startsOn, to: LocalDate.min(sheet.endsOn, worktimeToday(ctx)) });
}

/**
 * The relationships of a Legal Entity that have a Working-time Arrangement on some day of
 * `[from, to]`, each with its employment facts.
 */
export async function trackedRelationships(ctx: OperationContext, input: { legalEntityId: Id; from: LocalDate; to: LocalDate }): Promise<readonly Id[]> {
  const rows = await ctx.tx.selectDistinct({ subjectId: worktimeArrangement.subjectId }).from(worktimeArrangement).where(and(
    eq(worktimeArrangement.organizationId, ctx.organization.id),
    isNull(worktimeArrangement.supersededAt),
    lte(worktimeArrangement.validFrom, input.to),
    or(isNull(worktimeArrangement.validTo), gt(worktimeArrangement.validTo, input.from)),
  ));
  const out: Id[] = [];
  for (const row of rows) {
    const facts = await people(ctx).employment(ctx, { relationshipId: row.subjectId });
    if (facts && facts.legalEntityId === input.legalEntityId) out.push(row.subjectId);
  }
  return out.sort();
}
