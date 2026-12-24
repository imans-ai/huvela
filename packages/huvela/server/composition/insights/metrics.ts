/** Pair scheduled and absent seconds before aggregation. Never expose absence categories. */
import { type FactsView, type PopulationSpineRow, factsMany, populationSpine, spine } from '../../areas/people';
import { absenceSegmentFacts } from '../../areas/time-off';
import { type ExpectedDay, closedPeriodFacts, closedPeriodThrough, loadExpectedDays } from '../../areas/worktime';
import { registerCapability } from '../../kernel/access';
import { type FactSourceRegistration, type MetricDefinition, type Period, type SourceColumn, registerFactSource, registerMetric } from '../../kernel/analytics';
import { calendarYear } from '../../kernel/calendar';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { Instant, LocalDate, TimeZone } from '../../kernel/time';
import { currentTeam } from './team-workforce';

const copy = 'huvela.insights.absence';
const entitlement = 'huvela.insights.aggregate_absence_health';
export const ABSENCE_RATE = 'insights.absence_rate';
type Segment = Awaited<ReturnType<typeof absenceSegmentFacts>>[number];
interface Window { from: Instant; to: Instant }
const unplanned = new Set(['sickness', 'work_accident', 'unjustified']);
const seconds = (from: Instant, to: Instant) => Math.max(0, Instant.durationBetween(from, to).toSeconds());

function append<K, V>(groups: Map<K, V[]>, key: K, value: V): void {
  const group = groups.get(key);
  if (group) group.push(value);
  else groups.set(key, [value]);
}

function unionSeconds(windows: Window[]): number {
  let total = 0;
  let end: Instant | null = null;
  for (const { from, to } of windows.sort((a, b) => a.from.localeCompare(b.from))) {
    total += seconds(end && end > from ? end : from, to);
    if (!end || to > end) end = to;
  }
  return total;
}

function absentOn(date: LocalDate, segments: readonly Segment[], scheduled: number, expected?: ExpectedDay): number {
  if (scheduled === 0 || segments.length === 0) return 0;
  if (segments.some(segment => segment.day_part === 'full')) return scheduled;
  const halves = new Set(segments.filter(segment => segment.day_part !== 'interval').map(segment => segment.day_part));
  const work = expected?.segments.filter(segment => segment.kind === 'work') ?? [];
  const windows = segments.flatMap((segment) => {
    if (!segment.starts_at || !segment.ends_at) return [];
    if (!expected) return [{ from: Instant.fromLocal(date, segment.starts_at, TimeZone.utc), to: Instant.fromLocal(date, segment.ends_at, TimeZone.utc) }];
    const from = Instant.fromLocal(date, segment.starts_at, expected.zone);
    const to = Instant.fromLocal(date, segment.ends_at, expected.zone);
    return work.length === 0
      ? [{ from, to }]
      : work.map(window => ({
          from: from > window.from ? from : window.from, to: to < window.to ? to : window.to,
        })).filter(window => window.from < window.to);
  });
  return Math.min(scheduled, Math.round(halves.size * scheduled / 2) + unionSeconds(windows));
}

/** Fallback only with a dated contract and a known labour calendar. No nominal eight-hour day. */
function fallbackOf(ctx: OperationContext) {
  const calendars = new Map<string, ReturnType<typeof calendarYear>>();
  const facts = new Map<Id, { from: LocalDate; until: LocalDate | null; value: FactsView | undefined }>();
  return async (date: LocalDate, ids: readonly Id[]) => {
    const missing = ids.filter((id) => {
      const known = facts.get(id);
      return !known || date < known.from || (known.until !== null && date >= known.until);
    });
    if (missing.length) {
      const found = await factsMany(ctx, { relationshipIds: missing, date, groups: ['contract_terms', 'work_setting'] });
      for (const id of missing) {
        const value = found.get(id);
        const changes = Object.values(value?.groups ?? {}).flatMap((group) => {
          const until = group.state === 'known' ? group.to : group.state === 'unknown' ? group.knownFrom : null;
          return until && until > date ? [until] : [];
        }).sort();
        facts.set(id, { from: date, until: changes[0] ?? null, value });
      }
    }
    const result = new Map<Id, number>();
    for (const id of ids) {
      const value = facts.get(id)?.value;
      const terms = value?.groups.contract_terms;
      const setting = value?.groups.work_setting;
      if (!value || terms?.state !== 'known' || setting?.state !== 'known') continue;
      const weekly = Number((terms.value as { weeklyHours?: string | null }).weeklyHours);
      const { establishmentId } = setting.value as { establishmentId: Id };
      if (!Number.isFinite(weekly) || weekly <= 0 || !establishmentId) continue;
      const year = LocalDate.parts(date).year;
      const key = `${establishmentId}:${year}`;
      let reading = calendars.get(key);
      if (!reading) {
        reading = calendarYear(ctx, { establishmentId, year });
        calendars.set(key, reading);
      }
      const calendar = await reading;
      if (calendar.status !== 'found') continue;
      const { restDays, closedBy } = calendar.dayKinds.labour;
      if (restDays.length === 7) continue;
      const closed = restDays.includes(LocalDate.dayOfWeek(date)) || calendar.holidays.some(holiday => holiday.date === date && closedBy.includes(holiday.scope));
      result.set(id, closed ? 0 : Math.round(weekly * 3600 / (7 - restDays.length)));
    }
    return result;
  };
}

async function absenceDays(ctx: OperationContext, relationshipIds: readonly Id[], period: Period) {
  const rows: { relationship: Id; date: LocalDate; scheduled: number; absent: number; unplanned: number; basis: string }[] = [];
  if (!relationshipIds.length) return rows;
  const active = new Map<Id, PopulationSpineRow[]>();
  for (const row of await spine(ctx, { period, relationshipIds })) {
    if (!row.restricted) append(active, row.relationshipId, row);
  }
  const segments = new Map<Id, Segment[]>();
  for (const segment of await absenceSegmentFacts(ctx, { relationshipIds: [...active.keys()], ...period })) {
    if (segment.category === 'vacation' || segment.category === 'compensatory') continue;
    append(segments, segment.relationship, segment);
  }
  const fallback = fallbackOf(ctx);
  for (let from = period.from; from <= period.to; from = LocalDate.addDays(from, 366)) {
    const to = LocalDate.min(period.to, LocalDate.addDays(from, 365));
    const ids = [...active].filter(([, intervals]) => intervals.some(row => row.from <= to && (row.to === null || row.to >= from))).map(([id]) => id);
    const { days } = await loadExpectedDays(ctx, { relationshipIds: ids, from, to, ignoreAbsences: true });
    for (let date = from; date <= to; date = LocalDate.addDays(date, 1)) {
      const onDate = ids.filter(id => active.get(id)?.some(row => row.from <= date && (row.to === null || row.to >= date)));
      const estimates = await fallback(date, onDate.filter(id => days.get(id)?.get(date)?.state !== 'known'));
      for (const relationship of onDate) {
        const expected = days.get(relationship)?.get(date);
        const known = expected?.state === 'known' ? expected : undefined;
        const scheduled = known?.contractualSeconds ?? estimates.get(relationship);
        if (scheduled === 0) continue;
        const away = segments.get(relationship)?.filter(segment => segment.from <= date && segment.to >= date) ?? [];
        rows.push({ relationship, date, scheduled: scheduled ?? 0,
          absent: scheduled === undefined ? 0 : absentOn(date, away, scheduled, known),
          unplanned: scheduled === undefined ? 0 : absentOn(date, away.filter(segment => unplanned.has(segment.category)), scheduled, known),
          basis: scheduled === undefined ? 'missing_schedule' : known ? 'expected' : 'contract_pattern',
        });
      }
    }
  }
  return rows;
}

const column = (role: SourceColumn['role'], type: SourceColumn['type'], dataClass: SourceColumn['dataClass'] = 'employment'): SourceColumn => ({ role, type, dataClass });
const coverageNotes = [`${copy}.contract_pattern`, `${copy}.missing_schedule`];
const source: FactSourceRegistration = {
  code: 'insights.absence_days', version: 1, grain: 'event', subject: 'relationship', restricted: 'excluded',
  supportsAsKnownAt: false, cacheable: false,
  columns: {
    relationship: column('key', 'id'), date: column('date', 'date'), scheduled: column('quantity', 'number'),
    absent: column('quantity', 'number'),
    basis: column('dimension', 'code'),
  },
  coverageColumn: { column: 'basis', states: {
    contract_pattern: { labelKey: `${copy}.coverage_pattern` },
    missing_schedule: { labelKey: `${copy}.coverage_missing`, exclude: true },
  } },
  excludesKey: `${copy}.missing_schedule`,
  // Closed totals alone cannot place an absence inside a scheduled day. They supply the closure
  // boundary, while the paired facts use the dated daily schedule (or labelled fallback).
  async closedThrough(ctx, scope) {
    const through = await closedPeriodThrough(ctx, scope);
    return through && LocalDate.min(through, LocalDate.addDays(Instant.inZone(ctx.clock.now(), TimeZone.utc).date, -1));
  },
  coverage: async () => ({ completeSince: null, notes: coverageNotes }),
  async rows(ctx, { relationshipIds, period }) {
    return (await absenceDays(ctx, relationshipIds, period)).map(({ relationship, date, scheduled, absent, basis }) => ({ relationship, date, scheduled, absent, basis }));
  },
};

const sensitiveSource: FactSourceRegistration = {
  ...source,
  code: 'insights.unplanned_absence_days',
  columns: { ...source.columns, absent: column('quantity', 'number', 'health_occupational') },
  async rows(ctx, { relationshipIds, period }) {
    return (await absenceDays(ctx, relationshipIds, period)).map(({ relationship, date, scheduled, unplanned, basis }) => ({ relationship, date, scheduled, absent: unplanned, basis }));
  },
};

function definition(sensitive: boolean): MetricDefinition {
  const name = sensitive ? 'unplanned' : 'all';
  const measure = { source: sensitive ? sensitiveSource.code : source.code, window: 'in_period', kind: 'sum' } as const;
  const dimensions = ['legal_entity', 'establishment', 'unit'];
  return {
    version: 1, change: 'compatible', changelogKey: `${copy}.initial`, formulaKey: `${copy}.${name}.formula`,
    aggregation: 'ratio', unit: 'percent', scale: 100, additivity: 'non_additive', zeroDenominator: 'not_applicable',
    tier: sensitive ? 'sensitive' : 'open', ...(sensitive ? { capability: entitlement, requireEntitlement: true } : {}),
    dimensions, filters: dimensions, drill: null, exclusionsKey: source.excludesKey,
    numerator: { ...measure, column: 'absent' }, denominator: { ...measure, column: 'scheduled' },
    fixture: { expected: 0, query: (on) => {
      // The month before the story's current leaves includes scheduled work and no absence.
      const from = LocalDate.startOfMonth(LocalDate.addMonths(on, -3));
      return { period: { from, to: LocalDate.endOfMonth(from) }, granularity: 'total' };
    } },
  };
}

export function register(): void {
  registerCapability(entitlement, { owner: 'insights', stages: ['worker'], self: 'none', manager: 'none' });
  registerFactSource(source);
  registerFactSource(sensitiveSource);
  registerMetric({ code: ABSENCE_RATE, labelKey: `${copy}.all.title`, definition: definition(false) });
  registerMetric({ code: 'insights.unplanned_absence_rate', labelKey: `${copy}.unplanned.title`, definition: definition(true) });
}

/** The manager lens counts only current authorized reports. There is no health-only variant. */
export async function teamTime(ctx: OperationContext, period: Period) {
  const scope = { kind: 'organization' } as const;
  const relationshipIds = (await currentTeam(ctx)).map(row => row.relationshipId);
  const rows = await absenceDays(ctx, relationshipIds, period);
  const scheduled = rows.reduce((sum, row) => sum + row.scheduled, 0);
  const closed = await closedPeriodFacts(ctx, { relationshipIds, period });
  const overtime = closed.filter(row => row.from >= period.from && row.to <= period.to);
  const closedThrough = await populationSpine.closedThrough(ctx, scope);
  return {
    absence_rate: scheduled > 0 ? rows.reduce((sum, row) => sum + row.absent, 0) / scheduled : null,
    overtime: overtime.length ? overtime.reduce((sum, row) => sum + row.overtime_band_1 + row.overtime_band_2 + row.overtime_rest_day + row.overtime_holiday, 0) : null,
    provisional: closedThrough === null || closedThrough < period.to || relationshipIds.some(id => !closed.some(row => row.relationship === id && row.to >= period.to)),
    calculatedAt: ctx.clock.now(),
  };
}
