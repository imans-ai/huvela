/**
 * The contracts of the hand-offs, as adapters, typed fakes and data, for contract tests and for the
 * areas that implement the other side. The composition registers the real providers; the fake is
 * for tests.
 *
 * - Time tracking answers `workPattern` (the `entitlements` group's port) from its `expectedDays`:
 *   `workPatternFromExpectedDays` is that adapter, written against the Expected Day shape.
 * - Time tracking answers `attendanceGaps` from its finding `no_marks_expected_day` on settled days:
 *   `fakeAttendanceGaps` is the fake its contract test drives.
 * - Time tracking's port `worktime.absences` (`excused`) is answered from `awayOn`:
 *   `excusedFromAway` is that adapter.
 * - Payroll's `time_off` Input Source reads `payrollFacts` and `factsChangedSince`:
 *   `PAYROLL_FACTS_CONTRACT` lists what it may rely on.
 */
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import type { AwayStretch } from '../reads';
import type { AttendanceGap, AttendanceGapsProvider } from './ports';

// ---------------------------------------------------------------------------------------------
// Work pattern from time tracking's Expected Days

/** Time tracking's Expected Day, as far as the adapter reads it. */
export interface ExpectedDayShape {
  readonly date: LocalDate;
  readonly state: 'known' | 'unknown';
  readonly kind: 'work' | 'rest' | 'holiday' | 'open';
  readonly contractualSeconds: number;
}

/** The answer of the `entitlements` group's work-pattern port for one date (`WorkDayAnswer`). */
export interface WorkDayShape {
  readonly date: LocalDate;
  readonly working: boolean;
  readonly scheduledHours: string;
  readonly restDay: boolean;
}

/**
 * The adapter: a date is working when time tracking expects work; a rest day is its `rest` kind; a
 * holiday is not working and not a rest day; the scheduled hours are the contractual seconds. Any
 * `unknown` day makes the whole answer `unknown` (the area then falls back to the calendar and says
 * `assumed`), never a guessed zero.
 */
export function workPatternFromExpectedDays(days: readonly ExpectedDayShape[]): readonly WorkDayShape[] | 'unknown' {
  if (days.some(day => day.state === 'unknown')) return 'unknown';
  return days.map(day => ({
    date: day.date,
    working: day.kind === 'work' && day.contractualSeconds > 0,
    scheduledHours: day.kind === 'work' ? (day.contractualSeconds / 3600).toFixed(4).replace(/\.?0+$/, '') : '0',
    restDay: day.kind === 'rest',
  }));
}

// ---------------------------------------------------------------------------------------------
// Attendance gaps

/** A fake provider over a fixed list; it records the hand-backs it receives. */
export function fakeAttendanceGaps(gaps: readonly AttendanceGap[], options: { unavailable?: boolean } = {}): AttendanceGapsProvider & { readonly handedBack: readonly string[] } {
  const handedBack: string[] = [];
  return {
    handedBack,
    async gaps(_ctx: OperationContext, input) {
      if (options.unavailable) return 'unavailable';
      return gaps.filter(gap => gap.date >= input.from && gap.date <= input.to && (!input.relationshipId || gap.relationshipId === input.relationshipId));
    },
    async handBack(_ctx: OperationContext, input) {
      handedBack.push(input.key);
    },
  };
}

/** What the gap contract test checks, as data. */
export const ATTENDANCE_GAPS_CONTRACT = [
  { name: 'settled days only', rule: 'a gap is reported only for a day time tracking has settled; an open day is never a gap' },
  { name: 'stable key', rule: 'the same expected day keeps its key across revisions; a new revision changes `revision`, not `key`' },
  { name: 'resolved by an Absence', rule: 'once `classifyGap` writes an Absence for the day, the finding resolves and the gap is no longer reported' },
  { name: 'hand-back', rule: '`handBack` is called once per gap classified as no absence, inside the classifying transaction' },
  { name: 'not connected', rule: 'with no provider registered the worklist answers `source: not_connected` and no items, never an error' },
] as const;

// ---------------------------------------------------------------------------------------------
// worktime.absences (port of time tracking, answered by time off)

/** Time tracking's excused interval. */
export interface ExcusedShape {
  readonly relationshipId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly wholeDay: boolean;
  readonly startTime: string | null;
  readonly endTime: string | null;
  /** Paid by someone (the time is not lost to the worker); `pending` counts as paid until decided. */
  readonly paid: boolean;
  /** A reason class with no health meaning: `bank_compensation` for the hour bank, `absence` otherwise. */
  readonly reasonClass: 'bank_compensation' | 'absence';
  readonly sourceRef: string;
}

/** The adapter from `awayOn` to time tracking's `excused` answer. No absence category is passed. */
export function excusedFromAway(stretches: readonly AwayStretch[], compensatoryAbsenceIds: ReadonlySet<Id>): readonly ExcusedShape[] {
  return stretches.map(stretch => ({
    relationshipId: stretch.relationshipId,
    from: stretch.from,
    to: stretch.to,
    wholeDay: stretch.coverage === 'full_day',
    startTime: stretch.startTime,
    endTime: stretch.endTime,
    paid: stretch.payer !== 'none',
    reasonClass: compensatoryAbsenceIds.has(stretch.absenceId) ? 'bank_compensation' : 'absence',
    sourceRef: `time-off:${stretch.absenceId}:${stretch.segmentId}`,
  }));
}

// ---------------------------------------------------------------------------------------------
// Payroll

/** What payroll's `time_off` Input Source may rely on, as data for its contract test. */
export const PAYROLL_FACTS_CONTRACT = [
  { name: 'no money', rule: 'no fact carries an amount, a rate or a pay item; quantities are days or hours with their unit' },
  { name: 'stable ids', rule: 'a segment id never changes meaning: a change of an absence supersedes the segment with a new id' },
  { name: 'revision', rule: 'two reads with equal `revision` hold equal facts; any added, changed or cancelled fact changes it' },
  { name: 'as known at', rule: 'with `asKnownAt`, a segment recorded or an absence cancelled after the instant is answered as it stood before' },
  { name: 'needs review', rule: 'a payer `pending`, an unknown count, an open end or an unknown opening state makes the relationship `needs_review` with its reasons, never a zero' },
  { name: 'readings', rule: 'the readings cover the range: payroll pins them in its `payroll_inputs` lock, so a later Absence Timeline write raises a Period Impact' },
  { name: 'weekly rest', rule: '`weeklyRest` is always `uncomputed`: the weekly-rest loss is time tracking\'s week and the pack\'s rule' },
  { name: 'vacation grants', rule: 'a confirmed programming is handed over with its periods, days per month, days sold and the period they are paid with, the 13th-advance flag, late days and the pay-by date' },
  { name: 'journal order', rule: '`factsChangedSince` returns changes in (`recordedAt`, `id`) order and a cursor; a reader re-reads the last minutes, because a late commit may carry an earlier instant' },
] as const;

/** The days of a range, for a fake's answer. */
export function datesBetween(from: LocalDate, to: LocalDate): LocalDate[] {
  const out: LocalDate[] = [];
  for (let date = from; date <= to; date = LocalDate.addDays(date, 1)) out.push(date);
  return out;
}
