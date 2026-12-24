/**
 * Roster validation: pure. The core turns the shifts a publication would make into instants and
 * hands them, with what it knows about each member, to the Country Pack's `validateRoster`; the
 * pack answers with a `RosterPolicy` per member (its thresholds and which rule is a block, a hard
 * block a publisher may override with a reason, or a warning), and `evaluateRoster` applies it. A
 * rule the policy leaves out is not checked.
 *
 * - `overlapping_shifts`: two shifts of one relationship overlap (work or standby).
 * - `relationship_not_active`: a shift before the relationship starts or after it ends.
 * - `no_arrangement`: a shift on a date without a Working-time Arrangement.
 * - `rest_between_shifts_short`: the rest before a shift is under the minimum (the week before the
 *   roster counts, from the Expected Days).
 * - `weekly_rest_missing`: no rest of the minimum length in a legal week the roster covers whole.
 * - `consecutive_days`: more consecutive worked days than the maximum.
 * - `weekly_hours_over`, `daily_hours_over`: planned hours over the limits; a long shift followed
 *   by the rest a compensated regime gives (12x36) is not over the daily limit.
 * - `approved_absence`: a shift on a day time off has settled as away.
 * - `restriction_conflict`: a reason-free constraint (a health restriction that limits night work)
 *   says the shift should not be planned; never the reason.
 * - `minor_night_work`, `minor_overtime`: a worker under 18 on night work or beyond the standard day.
 *
 * Weeks are legal weeks starting on `weekStartsOn`; a week the range covers only in part is not
 * checked for weekly rest or hours (its other days are in another roster).
 */
import type { Id } from '../../../../kernel/ids';
import { type DayOfWeek, Instant, LocalDate, LocalTime, type TimeZone } from '../../../../kernel/time';
import type { ParameterValues } from '../../arrangements/ports';
import type { ShiftTemplateContent, WallTime } from '../../arrangements/domain/schedules';

export const PLANNED_KINDS = ['work', 'standby', 'rest'] as const;
export type PlannedKind = (typeof PLANNED_KINDS)[number];

/** What a reason-free constraint limits; `minor` is a worker under 18. */
export const ROSTER_LIMITS = ['night_work', 'overtime', 'standby', 'long_shift', 'minor'] as const;
export type RosterLimit = (typeof ROSTER_LIMITS)[number];

/** A constraint on planning a relationship, without its reason. */
export interface RosterConstraint {
  readonly relationshipId: Id;
  readonly limit: RosterLimit;
  readonly from: LocalDate;
  /** The first date it no longer applies; `null` while open-ended. */
  readonly to: LocalDate | null;
  /** For `long_shift`: the most worked seconds a day. */
  readonly maxDailySeconds: number | null;
}

export const ROSTER_CODES = [
  'overlapping_shifts', 'relationship_not_active', 'no_arrangement', 'rest_between_shifts_short', 'weekly_rest_missing', 'consecutive_days',
  'weekly_hours_over', 'daily_hours_over', 'approved_absence', 'restriction_conflict', 'minor_night_work', 'minor_overtime',
] as const;
export type RosterCode = (typeof ROSTER_CODES)[number];

/** One segment of a shift in instants. */
export interface TimedSegment {
  readonly kind: 'work' | 'break' | 'standby';
  readonly from: Instant;
  readonly to: Instant;
}

/** A shift the publication would make, in instants. */
export interface CheckedShift {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly kind: PlannedKind;
  readonly segments: readonly TimedSegment[];
  /** The contractual seconds of the shift (work plus paid breaks). */
  readonly workSeconds: number;
}

/** What the core knows about one member of the roster. */
export interface MemberCheck {
  readonly relationshipId: Id;
  readonly zone: TimeZone;
  readonly start: LocalDate;
  /** The last day of the relationship; `null` while open-ended. */
  readonly end: LocalDate | null;
  readonly withoutArrangement: readonly LocalDate[];
  /** What time off has settled as away (never provisional, never the reason). */
  readonly absences: readonly { readonly date: LocalDate; readonly wholeDay: boolean; readonly from: Instant | null; readonly to: Instant | null }[];
  readonly constraints: readonly RosterConstraint[];
  /** Work expected in the week before the roster, from the Expected Days (rest and consecutive days across the start). */
  readonly before: readonly { readonly date: LocalDate; readonly from: Instant; readonly to: Instant }[];
  readonly contract: { readonly weeklySeconds: number | null; readonly subtype: string | null };
  /** The pack's parameters, resolved for the member on the roster's first date. */
  readonly parameters: ParameterValues;
}

/** What `validateRoster` reads. */
export interface RosterCheck {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly weekStartsOn: DayOfWeek;
  readonly shifts: readonly CheckedShift[];
  readonly members: readonly MemberCheck[];
}

/** A finding: `block` refuses the publication (unless `overridable` and a reason is given); `warn` and `info` are shown and kept. */
export interface RosterFinding {
  readonly code: RosterCode | string;
  readonly severity: 'block' | 'warn' | 'info';
  readonly overridable: boolean;
  readonly relationshipId: Id | null;
  readonly date: LocalDate | null;
  readonly params: Readonly<Record<string, string | number>>;
}

export interface RosterRule {
  readonly severity: 'block' | 'warn' | 'info';
  readonly overridable?: boolean;
}

/** A pack's thresholds and rules for one member; `null` thresholds are not checked. */
export interface RosterPolicy {
  readonly restBetweenShiftsMin: number | null;
  readonly weeklyRestMin: number | null;
  readonly consecutiveDaysMax: number | null;
  readonly weeklyMax: number | null;
  readonly dailyMax: number | null;
  /** A long shift that is followed by at least this rest is not over the daily limit (12x36). */
  readonly compensatedShift: { readonly maxSeconds: number; readonly restAfterSeconds: number } | null;
  /** The night window in seconds from midnight (it may cross midnight). */
  readonly night: { readonly startSecond: number; readonly endSecond: number } | null;
  /** The standard day, for overtime constraints. */
  readonly dailyStandard: number | null;
  readonly rules: Readonly<Partial<Record<RosterCode, RosterRule>>>;
}

const ms = (instant: Instant) => Instant.toEpochMilliseconds(instant);
const secondsBetween = (from: Instant, to: Instant) => Math.round((ms(to) - ms(from)) / 1000);

const toInstant = (date: LocalDate, wall: WallTime, zone: TimeZone): Instant =>
  Instant.fromLocal(LocalDate.addDays(date, wall.day), wall.time, zone, 'compatible');

/** The timed segments of a template on a date in a zone; a break placed nowhere has no instants and is left out. */
export function shiftSegments(content: ShiftTemplateContent, date: LocalDate, zone: TimeZone): TimedSegment[] {
  const out: TimedSegment[] = [];
  for (const segment of content.segments) {
    if (segment.from === null || segment.to === null) continue;
    out.push({ kind: segment.kind, from: toInstant(date, segment.from, zone), to: toInstant(date, segment.to, zone) });
  }
  return out.sort((a, b) => ms(a.from) - ms(b.from));
}

interface Span {
  readonly from: Instant;
  readonly to: Instant;
}

/** The span of a shift's work, or of its work and standby. */
function spanOf(shift: CheckedShift, kinds: readonly TimedSegment['kind'][]): Span | null {
  const parts = shift.segments.filter(segment => kinds.includes(segment.kind));
  if (parts.length === 0) return null;
  return {
    from: parts.reduce((min, part) => (ms(part.from) < ms(min) ? part.from : min), parts[0]!.from),
    to: parts.reduce((max, part) => (ms(part.to) > ms(max) ? part.to : max), parts[0]!.to),
  };
}

const overlapSeconds = (a: Span, b: Span) => Math.max(0, Math.min(ms(a.to), ms(b.to)) - Math.max(ms(a.from), ms(b.from))) / 1000;

/** Seconds of a shift's work inside the night window of its own and the neighbouring dates. */
export function nightSeconds(shift: CheckedShift, zone: TimeZone, night: { readonly startSecond: number; readonly endSecond: number }): number {
  const windows: Span[] = [];
  for (const offset of [-1, 0, 1]) {
    const date = LocalDate.addDays(shift.date, offset);
    const crosses = night.startSecond > night.endSecond;
    windows.push({
      from: Instant.fromLocal(date, LocalTime.fromSecondOfDay(night.startSecond), zone, 'compatible'),
      to: Instant.fromLocal(crosses ? LocalDate.addDays(date, 1) : date, LocalTime.fromSecondOfDay(night.endSecond), zone, 'compatible'),
    });
  }
  let total = 0;
  for (const segment of shift.segments) {
    if (segment.kind !== 'work') continue;
    for (const window of windows) total += overlapSeconds(segment, window);
  }
  return Math.round(total);
}

const weekStartOf = (date: LocalDate, weekStartsOn: number) => LocalDate.addDays(date, -((LocalDate.dayOfWeek(date) - weekStartsOn + 7) % 7));

const activeOn = (constraint: RosterConstraint, date: LocalDate) =>
  LocalDate.compare(constraint.from, date) <= 0 && (constraint.to === null || LocalDate.compare(date, constraint.to) < 0);

/** Applies one member's policy to its shifts. */
function evaluateMember(check: RosterCheck, member: MemberCheck, policy: RosterPolicy): RosterFinding[] {
  const findings: RosterFinding[] = [];
  const add = (code: RosterCode, date: LocalDate | null, params: Record<string, string | number> = {}) => {
    const rule = policy.rules[code];
    if (!rule) return;
    findings.push({ code, severity: rule.severity, overridable: rule.severity === 'block' && rule.overridable === true, relationshipId: member.relationshipId, date, params });
  };
  const shifts = check.shifts
    .filter(shift => shift.relationshipId === member.relationshipId)
    .sort((a, b) => LocalDate.compare(a.date, b.date));
  const planned = shifts.filter(shift => shift.kind !== 'rest');

  // Structure: overlaps, dates outside the relationship, dates without an Arrangement.
  const spans = planned
    .map(shift => ({ shift, span: spanOf(shift, ['work', 'standby', 'break']) }))
    .filter((item): item is { shift: CheckedShift; span: Span } => item.span !== null)
    .sort((a, b) => ms(a.span.from) - ms(b.span.from));
  for (let index = 1; index < spans.length; index++) {
    const previous = spans[index - 1]!;
    const current = spans[index]!;
    if (ms(current.span.from) < ms(previous.span.to)) add('overlapping_shifts', current.shift.date, { other: previous.shift.date });
  }
  const without = new Set(member.withoutArrangement);
  for (const shift of planned) {
    if (LocalDate.compare(shift.date, member.start) < 0 || (member.end !== null && LocalDate.compare(shift.date, member.end) > 0)) add('relationship_not_active', shift.date);
    else if (without.has(shift.date)) add('no_arrangement', shift.date);
  }

  // Rest between shifts, from the last work before each shift (the week before the roster included).
  const works = [
    ...member.before.map(item => ({ date: item.date, span: { from: item.from, to: item.to } as Span, planned: false })),
    ...planned.flatMap((shift) => {
      const span = spanOf(shift, ['work']);
      return span ? [{ date: shift.date, span, planned: true }] : [];
    }),
  ].sort((a, b) => ms(a.span.from) - ms(b.span.from));
  if (policy.restBetweenShiftsMin !== null) {
    let lastEnd: Instant | null = null;
    for (const work of works) {
      if (work.planned && lastEnd !== null) {
        const rest = secondsBetween(lastEnd, work.span.from);
        if (rest >= 0 && rest < policy.restBetweenShiftsMin) add('rest_between_shifts_short', work.date, { restSeconds: rest, minSeconds: policy.restBetweenShiftsMin });
      }
      if (lastEnd === null || ms(work.span.to) > ms(lastEnd)) lastEnd = work.span.to;
    }
  }

  // Consecutive worked days, counting the days before the roster.
  if (policy.consecutiveDaysMax !== null) {
    const worked = new Set(works.map(work => work.date));
    for (const shift of planned) {
      if (!works.some(work => work.planned && work.date === shift.date)) continue;
      let run = 0;
      for (let date = shift.date; worked.has(date); date = LocalDate.addDays(date, -1)) run += 1;
      if (run > policy.consecutiveDaysMax) add('consecutive_days', shift.date, { days: run, maxDays: policy.consecutiveDaysMax });
    }
  }

  // Weekly rest and weekly hours, for each legal week the range covers whole.
  for (let start = weekStartOf(check.from, check.weekStartsOn); LocalDate.compare(start, check.to) <= 0; start = LocalDate.addDays(start, 7)) {
    const end = LocalDate.addDays(start, 6);
    if (LocalDate.compare(start, check.from) < 0 || LocalDate.compare(end, check.to) > 0) continue;
    const inWeek = planned.filter(shift => LocalDate.compare(shift.date, start) >= 0 && LocalDate.compare(shift.date, end) <= 0);
    const seconds = inWeek.reduce((sum, shift) => sum + shift.workSeconds, 0);
    if (policy.weeklyMax !== null && seconds > policy.weeklyMax) add('weekly_hours_over', start, { seconds, maxSeconds: policy.weeklyMax });
    if (policy.weeklyRestMin !== null) {
      const window: Span = { from: Instant.startOfDay(start, member.zone), to: Instant.startOfDay(LocalDate.addDays(end, 1), member.zone) };
      let longest = 0;
      let cursor: Instant | null = null;
      for (const work of works) {
        if (ms(work.span.to) <= ms(window.from)) {
          cursor = cursor === null || ms(work.span.to) > ms(cursor) ? work.span.to : cursor;
          continue;
        }
        if (ms(work.span.from) >= ms(window.to)) break;
        const restFrom: Instant = cursor ?? window.from;
        if (ms(work.span.from) > ms(restFrom)) longest = Math.max(longest, secondsBetween(restFrom, work.span.from));
        cursor = cursor === null || ms(work.span.to) > ms(cursor) ? work.span.to : cursor;
      }
      const after = works.find(work => ms(work.span.from) >= ms(window.to));
      const tail: Instant = after?.span.from ?? window.to;
      longest = Math.max(longest, secondsBetween(cursor === null || ms(cursor) < ms(window.from) ? window.from : cursor, tail));
      if (longest < policy.weeklyRestMin) add('weekly_rest_missing', start, { restSeconds: longest, minSeconds: policy.weeklyRestMin });
    }
  }

  for (const shift of planned) {
    const span = spanOf(shift, ['work']);
    // Daily hours, except a compensated long shift (12x36: up to twelve hours, then thirty-six of rest).
    if (policy.dailyMax !== null && shift.workSeconds > policy.dailyMax && span) {
      const next = works.find(work => ms(work.span.from) >= ms(span.to));
      const compensated = policy.compensatedShift !== null
        && shift.workSeconds <= policy.compensatedShift.maxSeconds
        && (next === undefined || secondsBetween(span.to, next.span.from) >= policy.compensatedShift.restAfterSeconds);
      if (!compensated) add('daily_hours_over', shift.date, { seconds: shift.workSeconds, maxSeconds: policy.dailyMax });
    }
    // Approved absences: the whole day, or an interval that meets the shift.
    const whole = spanOf(shift, ['work', 'standby', 'break']);
    const away = member.absences.some(absence => absence.date === shift.date
      && (absence.wholeDay || (absence.from !== null && absence.to !== null && whole !== null && overlapSeconds({ from: absence.from, to: absence.to }, whole) > 0)));
    if (away) add('approved_absence', shift.date);
    // Reason-free constraints and minors.
    const night = policy.night ? nightSeconds(shift, member.zone, policy.night) : 0;
    const overtime = policy.dailyStandard !== null && shift.workSeconds > policy.dailyStandard;
    const standby = shift.kind === 'standby' || shift.segments.some(segment => segment.kind === 'standby');
    const limits = new Set<RosterLimit>();
    for (const constraint of member.constraints.filter(item => activeOn(item, shift.date))) {
      if (constraint.limit === 'minor') {
        if (night > 0) add('minor_night_work', shift.date, { nightSeconds: night });
        if (overtime) add('minor_overtime', shift.date, { seconds: shift.workSeconds });
        continue;
      }
      const conflicts = (constraint.limit === 'night_work' && night > 0)
        || (constraint.limit === 'overtime' && overtime)
        || (constraint.limit === 'standby' && standby)
        || (constraint.limit === 'long_shift' && constraint.maxDailySeconds !== null && shift.workSeconds > constraint.maxDailySeconds);
      if (conflicts && !limits.has(constraint.limit)) {
        limits.add(constraint.limit);
        add('restriction_conflict', shift.date, { limit: constraint.limit });
      }
    }
  }
  return findings;
}

/** Applies each member's policy to the roster: every finding, by member and date. */
export function evaluateRoster(check: RosterCheck, policyOf: (member: MemberCheck) => RosterPolicy): RosterFinding[] {
  const findings = check.members.flatMap(member => evaluateMember(check, member, policyOf(member)));
  return findings.sort((a, b) => (a.relationshipId ?? '').localeCompare(b.relationshipId ?? '') || (a.date ?? '').localeCompare(b.date ?? '') || a.code.localeCompare(b.code));
}

/** A number the parameters resolved, else the fallback. */
export function parameterNumber(parameters: ParameterValues, key: string, fallback: number | null): number | null {
  const value = parameters.values[key];
  return typeof value === 'number' ? value : fallback;
}
