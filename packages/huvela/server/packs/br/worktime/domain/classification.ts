/**
 * The Brazilian classification of working time (ADR 0042): the `br` implementation of the
 * `worktime.classification` port, as pure functions over the core's stages. Every rule cites its
 * legal basis (the values come from the Rule Parameters, whose Brazilian defaults are the dataset
 * `worktime.limits`). Not legal advice: the choices marked "pending validation" need specialist
 * validation.
 *
 * - Precision: marks are truncated to the minute for calculation; the stored
 *   punch keeps its seconds.
 * - Tolerance (CLT art. 58 §1; Súmula 366): variations of at most `tolerance_per_mark` at each
 *   mark and `tolerance_per_day` in the day are neither discounted nor paid; past either limit the
 *   whole difference counts (all or nothing).
 * - Night (CLT art. 73; Súmula 60 II): worked time between `night_start` and `night_end` in the
 *   local zone is night; the reduced hour (`night_hour_length`, 52m30s, factor 8/7) is an overlay
 *   (`night_converted_extra`) rounded half-up to whole seconds only at the end; when the whole work
 *   up to the night's end lay inside the night window and continued past it, the continuation is
 *   night by extension.
 * - Overtime: on a normal day, worked time beyond the day's expected time (after
 *   tolerance) is overtime, in a first band and, past `overtime_band_2_after`, a second one; on a
 *   rest day and on a holiday every worked second is rest-day or holiday overtime (Súmula 146);
 *   weekly overtime is classified in the period without counting a daily hour twice.
 * - Breaks (CLT art. 71): above `break_long_threshold` of work, at least `break_long_min`;
 *   above `break_short_threshold`, at least `break_short_min`; what is missing is `break_suppressed`
 *   (paid as an indemnity by payroll, art. 71 §4).
 * - Rest (CLT art. 66; Lei 605): `rest_between_shifts_min` between shifts, a weekly rest of
 *   `weekly_rest_min` plus the rest between shifts, at most `consecutive_days_max` worked days in a
 *   row; an unjustified absence in the week loses the paid weekly rest (Lei 605, art. 6).
 * - Control: a day in `exception` or `exempt` mode without the basis it names blocks
 *   the closing (`control_basis_missing`); an apprentice's overtime warns (CLT art. 432). The check
 *   of an Arrangement itself is `./arrangement-rules.ts`.
 */
import type {
  Comparison, DayClassification, DayInput, Finding, Mark, ParameterValues, PeriodClassification, PeriodInput, Quantities, Slice, ToleranceOutcome,
} from '../../../../areas/worktime';
import { Instant, LocalDate, LocalTime, type TimeZone } from '../../../../kernel/time';

export const BR_ALGORITHM = 'br-worktime-2026.1';

const MS = 1000;
const ms = (instant: Instant) => Instant.toEpochMilliseconds(instant);
const at = (epoch: number) => Instant.fromEpochMilliseconds(epoch);
const seconds = (from: Instant, to: Instant) => Math.max(0, Math.round((ms(to) - ms(from)) / MS));

/** The parameters the classification reads. */
export const BR_PARAMETERS = [
  'worktime.daily_hours_standard',
  'worktime.weekly_hours_standard',
  'worktime.daily_overtime_max',
  'worktime.weekly_rest_min',
  'worktime.rest_between_shifts_min',
  'worktime.consecutive_days_max',
  'worktime.tolerance_per_mark',
  'worktime.tolerance_per_day',
  'worktime.break_long_threshold',
  'worktime.break_long_min',
  'worktime.break_short_threshold',
  'worktime.break_short_min',
  'worktime.night_start',
  'worktime.night_end',
  'worktime.night_hour_length',
  'worktime.night_extension_applies',
  'worktime.overtime_band_2_after',
  'worktime.overtime_authorisation_required',
] as const;

/** Parameters without which a day cannot be classified: their absence leaves it `needs_review`. */
const REQUIRED = [
  'worktime.tolerance_per_mark',
  'worktime.tolerance_per_day',
  'worktime.night_start',
  'worktime.night_end',
  'worktime.night_hour_length',
  'worktime.break_long_threshold',
  'worktime.break_long_min',
  'worktime.break_short_threshold',
  'worktime.break_short_min',
] as const;

function number(parameters: ParameterValues, key: string): number | null {
  const value = parameters.values[key];
  return typeof value === 'number' ? value : null;
}

function flag(parameters: ParameterValues, key: string): boolean | null {
  const value = parameters.values[key];
  return typeof value === 'boolean' ? value : null;
}

const missing = (parameters: ParameterValues, keys: readonly string[]) => keys.filter(key => parameters.values[key] === undefined);

function finding(kind: string, severity: Finding['severity'], anchor: string, causes: readonly string[], params: Finding['params'] = {}, pack = false): Finding {
  return { kind, severity, anchor, fingerprint: [...causes].sort().join('|'), params, pack };
}

// ---------------------------------------------------------------------------------------------
// Precision and tolerance

/** The minute is the precision of calculation; the punch itself is never rounded. */
export function normalise(marks: readonly Mark[]): Mark[] {
  return marks.map(mark => ({ ...mark, at: at(Math.floor(ms(mark.at) / 60_000) * 60_000) }));
}

/** CLT art. 58 §1; Súmula 366: all or nothing, per mark and per day. */
export function tolerance(comparison: Comparison, parameters: ParameterValues): ToleranceOutcome {
  const perMark = number(parameters, 'worktime.tolerance_per_mark');
  const perDay = number(parameters, 'worktime.tolerance_per_day');
  const met = comparison.deviations.filter(deviation => deviation.actual !== null);
  if (perMark === null || perDay === null || met.length === 0 || met.length < comparison.deviations.length) {
    return { applied: false, ignoredSeconds: 0, comparison };
  }
  const residuals = met.map(deviation => Math.abs(deviation.seconds));
  const total = residuals.reduce((sum, value) => sum + value, 0);
  if (residuals.some(value => value > perMark) || total > perDay) return { applied: false, ignoredSeconds: 0, comparison };
  return {
    applied: true,
    ignoredSeconds: total,
    comparison: { ...comparison, lateSeconds: 0, earlyLeaveSeconds: 0, extraBeforeSeconds: 0, extraAfterSeconds: 0 },
  };
}

// ---------------------------------------------------------------------------------------------
// Tagging

interface Window {
  readonly from: number;
  readonly to: number;
}

/** The night windows touching an Operational Day, in the local zone: the evening before, the day and the next. */
export function nightWindows(date: LocalDate, zone: TimeZone, start: number, end: number): Window[] {
  return [-1, 0, 1].map((offset) => {
    const day = LocalDate.addDays(date, offset);
    const from = ms(Instant.fromLocal(day, LocalTime.fromSecondOfDay(start % 86_400), zone, 'compatible'));
    const endDay = end <= start ? LocalDate.addDays(day, 1) : day;
    const to = ms(Instant.fromLocal(endDay, LocalTime.fromSecondOfDay(end % 86_400), zone, 'compatible'));
    return { from, to };
  });
}

/** Cuts an interval at the given instants. */
function cut(from: number, to: number, points: readonly number[]): [number, number][] {
  const inside = [...new Set(points.filter(point => point > from && point < to))].sort((a, b) => a - b);
  const edges = [from, ...inside, to];
  return edges.slice(1).map((edge, index) => [edges[index]!, edge]);
}

/** Night slices, the extension past the night window (Súmula 60 II), the day kind and the source. */
export function tag(day: DayInput, parameters: ParameterValues): Slice[] {
  const start = number(parameters, 'worktime.night_start');
  const end = number(parameters, 'worktime.night_end');
  const extensionApplies = flag(parameters, 'worktime.night_extension_applies') ?? false;
  const windows = start !== null && end !== null ? nightWindows(day.date, day.zone, start, end) : [];
  const dayKind = day.expected.kind === 'rest' ? 'rest' : day.expected.kind === 'holiday' ? 'holiday' : 'normal';
  const worked = [...day.worked].sort((a, b) => ms(a.from) - ms(b.from));
  const first = worked[0] ? ms(worked[0].from) : null;

  // The extension: the work up to a night's end lay entirely in that night and went on past it.
  let extensionFrom: number | null = null;
  if (extensionApplies && first !== null) {
    for (const window of windows) {
      const crosses = worked.some(item => ms(item.from) < window.to && ms(item.to) > window.to);
      if (first >= window.from && first < window.to && crosses) extensionFrom = window.to;
    }
  }

  const points = windows.flatMap(window => [window.from, window.to]);
  const slices: Slice[] = [];
  for (const item of worked) {
    for (const [from, to] of cut(ms(item.from), ms(item.to), extensionFrom === null ? points : [...points, extensionFrom])) {
      const inWindow = windows.some(window => from >= window.from && to <= window.to);
      const extension = extensionFrom !== null && from >= extensionFrom && !inWindow;
      slices.push({
        from: at(from),
        to: at(to),
        kind: item.source === 'declared' ? 'declared' : 'worked',
        tags: { night: inWindow || extension, dayKind, ...(extension ? { extension: true } : {}), source: item.source === 'exception' ? 'exception' : item.source },
      });
    }
  }
  for (const item of day.breaks) slices.push({ from: item.from, to: item.to, kind: 'break', tags: { night: false, dayKind, source: item.source === 'pre_assigned' ? 'pre_assigned' : 'punched' } });
  for (const item of day.standby) slices.push({ from: item.from, to: item.to, kind: 'standby', tags: { night: false, dayKind, source: 'punched', location: item.location } });
  return slices.sort((a, b) => ms(a.from) - ms(b.from) || 0);
}

// ---------------------------------------------------------------------------------------------
// The day

/** The reduced night hour as exact seconds, half up (minutes_legal = minutes_real × 60 / 52.5). */
export function convertedNight(realSeconds: number, hourLength: number): number {
  if (hourLength <= 0 || realSeconds <= 0) return realSeconds;
  return Math.floor((realSeconds * 3600 * 2 + hourLength) / (2 * hourLength));
}

/** Splits worked slices chronologically into bands: regular up to the cap, then band 1, then band 2. */
function band(slices: readonly Slice[], kind: 'normal' | 'rest' | 'holiday' | 'open', regularCap: number, band2After: number | null): Slice[] {
  const out: Slice[] = [];
  let used = 0;
  for (const slice of slices) {
    if (slice.kind !== 'worked' && slice.kind !== 'declared') {
      out.push(slice);
      continue;
    }
    if (kind === 'rest' || kind === 'holiday' || kind === 'open') {
      const fixed = kind === 'rest' ? 'overtime_rest_day' : kind === 'holiday' ? 'overtime_holiday' : 'regular';
      out.push({ ...slice, tags: { ...slice.tags, band: fixed } });
      continue;
    }
    const limits: [number, 'regular' | 'overtime_band_1' | 'overtime_band_2'][] = [
      [regularCap, 'regular'],
      [band2After === null ? Number.POSITIVE_INFINITY : regularCap + band2After, 'overtime_band_1'],
      [Number.POSITIVE_INFINITY, 'overtime_band_2'],
    ];
    let from = ms(slice.from);
    const to = ms(slice.to);
    while (from < to) {
      const [limit, name] = limits.find(([value]) => used < value)!;
      const room = limit === Number.POSITIVE_INFINITY ? to - from : Math.max(0, (limit - used) * MS);
      const next = Math.min(to, from + room);
      out.push({ ...slice, from: at(from), to: at(next), tags: { ...slice.tags, band: name } });
      used += Math.round((next - from) / MS);
      from = next;
    }
  }
  return out;
}

/** The day's partition, overlays and comparison quantities, and its findings. */
export function classifyDay(day: DayInput, input: { slices: readonly Slice[]; tolerance: ToleranceOutcome }, parameters: ParameterValues): DayClassification {
  const expected = day.expected;
  const work = input.slices.filter(slice => slice.kind === 'worked' || slice.kind === 'declared');
  const workedSeconds = work.reduce((sum, slice) => sum + seconds(slice.from, slice.to), 0);
  const open = expected.state === 'unknown' || expected.kind === 'open' || expected.flexible;
  const dayKind: 'normal' | 'rest' | 'holiday' | 'open' = expected.kind === 'rest'
    ? 'rest'
    : expected.kind === 'holiday'
      ? 'holiday'
      : open ? 'open' : 'normal';
  const cap = input.tolerance.applied ? Number.POSITIVE_INFINITY : expected.remainingSeconds;
  const slices = band(input.slices, dayKind, cap, number(parameters, 'worktime.overtime_band_2_after'));

  const quantities: Record<string, number> = {};
  const add = (key: string, value: number) => {
    if (value > 0) quantities[key] = (quantities[key] ?? 0) + value;
  };
  for (const slice of slices) {
    const length = seconds(slice.from, slice.to);
    if (slice.kind === 'worked' || slice.kind === 'declared') {
      add(slice.tags.band ?? 'regular', length);
      if (slice.tags.night) add('night_clock', length);
    }
    if (slice.kind === 'break') add('break_taken', length);
    if (slice.kind === 'standby') add(slice.tags.location === 'on_premises' ? 'on_premises_standby' : 'standby', length);
  }
  const hourLength = number(parameters, 'worktime.night_hour_length');
  if (hourLength !== null && quantities.night_clock) add('night_converted_extra', convertedNight(quantities.night_clock, hourLength) - quantities.night_clock);

  const findings: Finding[] = [];
  // CLT art. 71: the break owed by the length of the work.
  const longThreshold = number(parameters, 'worktime.break_long_threshold');
  const shortThreshold = number(parameters, 'worktime.break_short_threshold');
  const owed = longThreshold !== null && workedSeconds > longThreshold
    ? number(parameters, 'worktime.break_long_min') ?? 0
    : shortThreshold !== null && workedSeconds > shortThreshold ? number(parameters, 'worktime.break_short_min') ?? 0 : 0;
  const taken = quantities.break_taken ?? 0;
  if (owed > 0 && taken < owed) {
    add('break_suppressed', owed - taken);
    findings.push(taken === 0
      ? finding('no_break', 'warning', 'day', ['no_break'], { owed })
      : finding('short_break', 'warning', 'day', ['short_break', String(taken)], { owed, taken }));
  }

  add('worked', workedSeconds);
  add('expected', expected.contractualSeconds);
  add('excused', expected.excusedSeconds);
  if (dayKind === 'normal' && !input.tolerance.applied) {
    add('late', input.tolerance.comparison.lateSeconds);
    add('early_leave', input.tolerance.comparison.earlyLeaveSeconds);
    add('deficit', Math.max(0, expected.remainingSeconds - workedSeconds));
  }

  // CLT art. 59: at most two extra hours a day.
  const overtime = (quantities.overtime_band_1 ?? 0) + (quantities.overtime_band_2 ?? 0);
  const dailyMax = number(parameters, 'worktime.daily_overtime_max');
  if (dailyMax !== null && overtime > dailyMax) findings.push(finding('over_daily_limit', 'warning', 'day', ['over_daily_limit'], { overtime, limit: dailyMax }));
  // CLT art. 432: no extension of an apprentice's day.
  if (day.contract.subtype === 'apprenticeship' && overtime > 0) findings.push(finding('apprentice_overtime', 'warning', 'day', ['apprentice_overtime'], { overtime }, true));
  // Exception mode and art. 62 need their evidence.
  if ((expected.controlMode === 'exception' || expected.controlMode === 'exempt') && !day.basis.control) {
    findings.push(finding('control_basis_missing', 'blocks_closing', 'day', ['control_basis_missing', expected.controlMode], { mode: expected.controlMode }, true));
  }

  const needsReview = missing(parameters, workedSeconds > 0 ? REQUIRED : []);
  return { slices, quantities, findings, needsReview };
}

/** CLT art. 66; Lei 605: rest between shifts and consecutive days. */
export function protections(day: DayInput, classification: DayClassification, parameters: ParameterValues): Finding[] {
  const findings: Finding[] = [];
  const work = classification.slices.filter(slice => slice.kind === 'worked' || slice.kind === 'declared');
  const first = work[0];
  const rest = number(parameters, 'worktime.rest_between_shifts_min');
  if (first && day.neighbours.previousWorkEnd && rest !== null) {
    const gap = seconds(day.neighbours.previousWorkEnd, first.from);
    if (gap < rest) findings.push(finding('rest_between_shifts_short', 'warning', 'day', ['rest_between_shifts_short', String(gap)], { rest: gap, minimum: rest }));
  }
  const maxDays = number(parameters, 'worktime.consecutive_days_max');
  if (work.length > 0 && maxDays !== null && day.neighbours.consecutiveWorkedDaysBefore + 1 > maxDays) {
    findings.push(finding('consecutive_days', 'warning', 'day', ['consecutive_days'], { days: day.neighbours.consecutiveWorkedDaysBefore + 1, limit: maxDays }));
  }
  return findings;
}

// ---------------------------------------------------------------------------------------------
// The week

/** Weekly overtime without counting a daily hour twice, weekly rest, lost paid rest. */
export function classifyPeriod(period: PeriodInput, parameters: ParameterValues): PeriodClassification {
  const quantities: Record<string, number> = {};
  const findings: Finding[] = [];
  const anchor = `week:${period.from}`;
  const sum = (key: string) => period.days.reduce((total, day) => total + (day.quantities[key as keyof Quantities] ?? 0), 0);
  const regular = sum('regular');
  const worked = sum('worked');
  const standard = number(parameters, 'worktime.weekly_hours_standard');
  const limit = period.contract.weeklySeconds ?? standard;
  if (period.flexible) {
    const target = period.days.reduce((total, day) => total + (day.expectedKind === 'work' ? day.contractualSeconds : 0), 0);
    const excused = sum('excused');
    if (worked > target) quantities.overtime_weekly = worked - target;
    if (target - excused > worked) quantities.deficit_weekly = target - excused - worked;
  }
  else if (limit !== null && regular > limit) {
    quantities.overtime_weekly = regular - limit;
  }

  // Weekly rest: 24 hours plus the rest between shifts, in one block (Lei 605; CLT art. 66).
  const weeklyRest = number(parameters, 'worktime.weekly_rest_min');
  const between = number(parameters, 'worktime.rest_between_shifts_min') ?? 0;
  if (weeklyRest !== null) {
    const spans = period.days.filter(day => day.firstWork && day.lastWork).map(day => ({ first: ms(day.firstWork!), last: ms(day.lastWork!), date: day.date }));
    const needed = (weeklyRest + between) * MS;
    let longest = 0;
    let previous = period.previousWorkEnd ? ms(period.previousWorkEnd) : null;
    for (const span of spans) {
      if (previous !== null) longest = Math.max(longest, span.first - previous);
      previous = span.last;
    }
    const lastWorked = spans.at(-1)?.date ?? null;
    const freeAtEnd = lastWorked === null ? period.days.length : LocalDate.daysBetween(lastWorked, period.to);
    if (spans.length > 0 && longest < needed && freeAtEnd < 1) {
      findings.push(finding('weekly_rest_missing', 'warning', anchor, ['weekly_rest_missing'], { longest: Math.round(longest / MS), minimum: needed / MS }));
    }
  }
  // Lei 605, art. 6: an unjustified Absence in the week loses that week's paid rest. Only an
  // Absence time off recorded counts; a day without marks is never one by itself.
  if (period.days.some(day => day.unjustifiedAbsence)) quantities.weekly_rest_lost_days = 1;

  const needsReview = missing(parameters, ['worktime.weekly_rest_min', 'worktime.rest_between_shifts_min']);
  return { quantities, findings, needsReview };
}
