/**
 * The `generic` classification of working time: no law, only what the Organization configured as
 * Company Policy values. Pure.
 *
 * - Seconds are kept (no precision rule); a tolerance applies only when both tolerance parameters
 *   are set, with the same all-or-nothing reading.
 * - A night window only when `night_start` and `night_end` are set; a reduced hour only when
 *   `night_hour_length` is set below an hour; no extension.
 * - Worked time beyond the day's expected time is overtime in one band, or two when
 *   `overtime_band_2_after` is set; rest-day and holiday work are their own kinds.
 * - Break minima, the daily overtime limit, rest between shifts, consecutive days and weekly hours
 *   are checked only when their parameters are set. Nothing is statutory: no finding says
 *   "unlawful", and a parameter left unset never makes a day `needs_review`.
 */
import type {
  Comparison, DayClassification, DayInput, Finding, Mark, ParameterValues, PeriodClassification, PeriodInput, Quantities, Slice, ToleranceOutcome,
} from '../../../../areas/worktime';
import { Instant, LocalDate, LocalTime, type TimeZone } from '../../../../kernel/time';

export const GENERIC_ALGORITHM = 'generic-worktime-2026.1';

export const GENERIC_PARAMETERS = [
  'worktime.weekly_hours_standard',
  'worktime.daily_overtime_max',
  'worktime.rest_between_shifts_min',
  'worktime.consecutive_days_max',
  'worktime.tolerance_per_mark',
  'worktime.tolerance_per_day',
  'worktime.break_long_threshold',
  'worktime.break_long_min',
  'worktime.night_start',
  'worktime.night_end',
  'worktime.night_hour_length',
  'worktime.overtime_band_2_after',
] as const;

const ms = (instant: Instant) => Instant.toEpochMilliseconds(instant);
const at = (epoch: number) => Instant.fromEpochMilliseconds(epoch);
const seconds = (from: Instant, to: Instant) => Math.max(0, Math.round((ms(to) - ms(from)) / 1000));

function number(parameters: ParameterValues, key: string): number | null {
  const value = parameters.values[key];
  return typeof value === 'number' ? value : null;
}

function finding(kind: string, severity: Finding['severity'], anchor: string, params: Finding['params'] = {}): Finding {
  return { kind, severity, anchor, fingerprint: kind, params, pack: false };
}

export const normalise = (marks: readonly Mark[]): Mark[] => [...marks];

export function tolerance(comparison: Comparison, parameters: ParameterValues): ToleranceOutcome {
  const perMark = number(parameters, 'worktime.tolerance_per_mark');
  const perDay = number(parameters, 'worktime.tolerance_per_day');
  const met = comparison.deviations.filter(deviation => deviation.actual !== null);
  if (perMark === null || perDay === null || met.length === 0 || met.length < comparison.deviations.length) return { applied: false, ignoredSeconds: 0, comparison };
  const residuals = met.map(deviation => Math.abs(deviation.seconds));
  const total = residuals.reduce((sum, value) => sum + value, 0);
  if (residuals.some(value => value > perMark) || total > perDay) return { applied: false, ignoredSeconds: 0, comparison };
  return { applied: true, ignoredSeconds: total, comparison: { ...comparison, lateSeconds: 0, earlyLeaveSeconds: 0, extraBeforeSeconds: 0, extraAfterSeconds: 0 } };
}

function windows(date: LocalDate, zone: TimeZone, start: number, end: number): { from: number; to: number }[] {
  return [-1, 0, 1].map((offset) => {
    const day = LocalDate.addDays(date, offset);
    return {
      from: ms(Instant.fromLocal(day, LocalTime.fromSecondOfDay(start % 86_400), zone, 'compatible')),
      to: ms(Instant.fromLocal(end <= start ? LocalDate.addDays(day, 1) : day, LocalTime.fromSecondOfDay(end % 86_400), zone, 'compatible')),
    };
  });
}

export function tag(day: DayInput, parameters: ParameterValues): Slice[] {
  const start = number(parameters, 'worktime.night_start');
  const end = number(parameters, 'worktime.night_end');
  const nights = start !== null && end !== null ? windows(day.date, day.zone, start, end) : [];
  const points = nights.flatMap(window => [window.from, window.to]);
  const dayKind = day.expected.kind === 'rest' ? 'rest' : day.expected.kind === 'holiday' ? 'holiday' : 'normal';
  const slices: Slice[] = [];
  for (const item of day.worked) {
    const edges = [ms(item.from), ...points.filter(point => point > ms(item.from) && point < ms(item.to)).sort((a, b) => a - b), ms(item.to)];
    for (let index = 1; index < edges.length; index++) {
      const from = edges[index - 1]!;
      const to = edges[index]!;
      slices.push({
        from: at(from),
        to: at(to),
        kind: item.source === 'declared' ? 'declared' : 'worked',
        tags: { night: nights.some(window => from >= window.from && to <= window.to), dayKind, source: item.source === 'exception' ? 'exception' : item.source },
      });
    }
  }
  for (const item of day.breaks) slices.push({ from: item.from, to: item.to, kind: 'break', tags: { night: false, dayKind, source: item.source === 'pre_assigned' ? 'pre_assigned' : 'punched' } });
  for (const item of day.standby) slices.push({ from: item.from, to: item.to, kind: 'standby', tags: { night: false, dayKind, source: 'punched', location: item.location } });
  return slices.sort((a, b) => ms(a.from) - ms(b.from));
}

export function classifyDay(day: DayInput, input: { slices: readonly Slice[]; tolerance: ToleranceOutcome }, parameters: ParameterValues): DayClassification {
  const expected = day.expected;
  const open = expected.state === 'unknown' || expected.kind === 'open' || expected.flexible;
  const kind = expected.kind === 'rest' ? 'rest' : expected.kind === 'holiday' ? 'holiday' : open ? 'open' : 'normal';
  const cap = input.tolerance.applied ? Number.POSITIVE_INFINITY : expected.remainingSeconds;
  const band2After = number(parameters, 'worktime.overtime_band_2_after');
  const quantities: Record<string, number> = {};
  const add = (key: string, value: number) => {
    if (value > 0) quantities[key] = (quantities[key] ?? 0) + value;
  };
  const slices: Slice[] = [];
  let used = 0;
  for (const slice of input.slices) {
    if (slice.kind !== 'worked' && slice.kind !== 'declared') {
      slices.push(slice);
      if (slice.kind === 'break') add('break_taken', seconds(slice.from, slice.to));
      if (slice.kind === 'standby') add(slice.tags.location === 'on_premises' ? 'on_premises_standby' : 'standby', seconds(slice.from, slice.to));
      continue;
    }
    let from = ms(slice.from);
    const to = ms(slice.to);
    while (from < to) {
      let name: 'regular' | 'overtime_band_1' | 'overtime_band_2' | 'overtime_rest_day' | 'overtime_holiday';
      let room = Number.POSITIVE_INFINITY;
      if (kind === 'rest') name = 'overtime_rest_day';
      else if (kind === 'holiday') name = 'overtime_holiday';
      else if (kind === 'open' || used < cap) {
        name = 'regular';
        room = kind === 'open' ? room : cap - used;
      }
      else if (band2After === null || used < cap + band2After) {
        name = 'overtime_band_1';
        room = band2After === null ? room : cap + band2After - used;
      }
      else name = 'overtime_band_2';
      const next = room === Number.POSITIVE_INFINITY ? to : Math.min(to, from + room * 1000);
      const length = Math.round((next - from) / 1000);
      slices.push({ ...slice, from: at(from), to: at(next), tags: { ...slice.tags, band: name } });
      add(name, length);
      if (slice.tags.night) add('night_clock', length);
      used += length;
      from = next;
    }
  }
  const hourLength = number(parameters, 'worktime.night_hour_length');
  if (hourLength !== null && hourLength < 3600 && quantities.night_clock) {
    add('night_converted_extra', Math.floor((quantities.night_clock * 7200 + hourLength) / (2 * hourLength)) - quantities.night_clock);
  }
  const findings: Finding[] = [];
  const threshold = number(parameters, 'worktime.break_long_threshold');
  const minimum = number(parameters, 'worktime.break_long_min');
  if (threshold !== null && minimum !== null && used > threshold && (quantities.break_taken ?? 0) < minimum) {
    add('break_suppressed', minimum - (quantities.break_taken ?? 0));
    findings.push(finding(quantities.break_taken ? 'short_break' : 'no_break', 'warning', 'day', { owed: minimum }));
  }
  add('worked', used);
  add('expected', expected.contractualSeconds);
  add('excused', expected.excusedSeconds);
  if (kind === 'normal' && !input.tolerance.applied) {
    add('late', input.tolerance.comparison.lateSeconds);
    add('early_leave', input.tolerance.comparison.earlyLeaveSeconds);
    add('deficit', Math.max(0, expected.remainingSeconds - used));
  }
  const overtime = (quantities.overtime_band_1 ?? 0) + (quantities.overtime_band_2 ?? 0);
  const dailyMax = number(parameters, 'worktime.daily_overtime_max');
  if (dailyMax !== null && overtime > dailyMax) findings.push(finding('over_daily_limit', 'warning', 'day', { overtime, limit: dailyMax }));
  return { slices, quantities, findings, needsReview: [] };
}

export function protections(day: DayInput, classification: DayClassification, parameters: ParameterValues): Finding[] {
  const findings: Finding[] = [];
  const first = classification.slices.find(slice => slice.kind === 'worked' || slice.kind === 'declared');
  const rest = number(parameters, 'worktime.rest_between_shifts_min');
  if (first && day.neighbours.previousWorkEnd && rest !== null && seconds(day.neighbours.previousWorkEnd, first.from) < rest) {
    findings.push(finding('rest_between_shifts_short', 'warning', 'day', { rest: seconds(day.neighbours.previousWorkEnd, first.from), minimum: rest }));
  }
  const maxDays = number(parameters, 'worktime.consecutive_days_max');
  if (first && maxDays !== null && day.neighbours.consecutiveWorkedDaysBefore + 1 > maxDays) {
    findings.push(finding('consecutive_days', 'warning', 'day', { days: day.neighbours.consecutiveWorkedDaysBefore + 1, limit: maxDays }));
  }
  return findings;
}

export function classifyPeriod(period: PeriodInput, parameters: ParameterValues): PeriodClassification {
  const quantities: Record<string, number> = {};
  const sum = (key: string) => period.days.reduce((total, day) => total + (day.quantities[key as keyof Quantities] ?? 0), 0);
  const limit = period.contract.weeklySeconds ?? number(parameters, 'worktime.weekly_hours_standard');
  if (period.flexible) {
    const target = period.days.reduce((total, day) => total + (day.expectedKind === 'work' ? day.contractualSeconds : 0), 0);
    if (sum('worked') > target) quantities.overtime_weekly = sum('worked') - target;
    if (target - sum('excused') > sum('worked')) quantities.deficit_weekly = target - sum('excused') - sum('worked');
  }
  else if (limit !== null && sum('regular') > limit) {
    quantities.overtime_weekly = sum('regular') - limit;
  }
  return { quantities, findings: [], needsReview: [] };
}
