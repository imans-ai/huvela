/**
 * The progress function of Key Results whose values come from Goal Updates (ADR 0110). Values are
 * stored; progress is derived, here, and returned with its coverage. Pure.
 *
 * - `number`, `percentage`, `currency` with `increase` or `decrease`: raw attainment
 *   `(current − start) / (target − start)`, signed and uncapped; `current` is the latest Reading.
 * - The same kinds with `maintain`: compliant slots over observed slots, with the slots of the
 *   observation cadence (`weekly` from Monday, `monthly` from the 1st) between the line's start and
 *   the earlier of its due date and today; the last Reading in a slot stands for it; a slot with no
 *   Reading is `unknown`, and coverage is observed slots over the slots that have ended (plus the
 *   current one once it has a Reading).
 * - `milestone`: the weight of the milestones done over the total weight, from the latest Reading.
 * - `binary`: 0 or 1, from the latest Reading.
 *
 * A line with no Reading is not measured: its attainment is `null`, never zero. Progress is the
 * attainment floored at 0 and capped at 1. A goal's progress is the weighted average of its active
 * measured lines, with coverage the measured weight over the active weight; `value` is `null` when
 * nothing is measured, and a goal with no Key Result is "not measured". The pace hint (`increase`
 * and `decrease` only, switchable per line) compares progress with the straight line between the
 * line's start and due dates, at a 15-point margin. No grade, no ranking, no score across goals.
 */
import { LocalDate } from '../../../../kernel/time';
import type { Bound, Direction, KeyResultKind, KeyResultState, Milestone, ObservationCadence } from './model';

/** One Key Result line as the progress function reads it; values are decimal strings. */
export interface ProgressLine {
  readonly id: string;
  readonly kind: KeyResultKind;
  readonly direction: Direction | null;
  readonly startValue: string | null;
  readonly targetValue: string | null;
  readonly bound: Bound | null;
  readonly lowerValue: string | null;
  readonly upperValue: string | null;
  readonly observationCadence: ObservationCadence | null;
  readonly milestones: readonly Milestone[];
  readonly weight: string;
  readonly pace: boolean;
  readonly state: KeyResultState;
  readonly startsOn: LocalDate;
  readonly dueOn: LocalDate;
}

/**
 * One Reading of a line (entered in a Goal Update): a value, the milestones done, or whether a
 * binary line is done. Later Readings of the same `asOf` come later in the list.
 */
export interface ProgressReading {
  readonly asOf: LocalDate;
  readonly value?: string | null;
  readonly milestonesDone?: readonly string[] | null;
  readonly done?: boolean | null;
}

export type Pace = 'ahead' | 'on_pace' | 'behind';

export interface LineProgress {
  readonly id: string;
  /** Raw attainment, signed and uncapped; `null`: not measured. */
  readonly attainment: number | null;
  /** The attainment floored at 0 and capped at 1; `null`: not measured. */
  readonly progress: number | null;
  /** 1 or 0 for a line measured or not; observed over expected slots for `maintain`. */
  readonly coverage: number;
  /** The latest value read, for display. */
  readonly current: string | null;
  readonly pace: Pace | null;
}

export interface GoalProgress {
  /** `null` when no active line is measured (or the goal has none). */
  readonly value: number | null;
  /** The measured weight over the total active weight; 0 with no active line. */
  readonly coverage: number;
  readonly lines: readonly LineProgress[];
}

/** The margin of the pace hint, in progress points. */
export const PACE_MARGIN = 0.15;

const decimal = (text: string | null | undefined): number | null => {
  if (text === null || text === undefined || text.trim() === '') return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
};

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** The Readings in order of `asOf`, keeping the given order for the same day. */
const ordered = (readings: readonly ProgressReading[]) => readings
  .map((reading, index) => ({ reading, index }))
  .sort((a, b) => LocalDate.compare(a.reading.asOf, b.reading.asOf) || a.index - b.index)
  .map(item => item.reading);

const latest = (readings: readonly ProgressReading[]): ProgressReading | null => ordered(readings).at(-1) ?? null;

/** The start of the slot a date falls in. */
export function slotStart(cadence: ObservationCadence, date: LocalDate): LocalDate {
  if (cadence === 'monthly') return LocalDate.startOfMonth(date);
  return LocalDate.addDays(date, 1 - LocalDate.dayOfWeek(date));
}

const nextSlot = (cadence: ObservationCadence, start: LocalDate) => (cadence === 'monthly' ? LocalDate.addMonths(start, 1) : LocalDate.addDays(start, 7));

function complies(bound: Bound | null, value: number, lower: number | null, upper: number | null): boolean {
  if (bound === 'at_least') return lower !== null && value >= lower;
  if (bound === 'at_most') return upper !== null && value <= upper;
  if (bound === 'within') return lower !== null && upper !== null && value >= lower && value <= upper;
  return false;
}

function maintainProgress(line: ProgressLine, readings: readonly ProgressReading[], today: LocalDate): Omit<LineProgress, 'id' | 'pace'> {
  const cadence = line.observationCadence ?? 'weekly';
  const last = LocalDate.min(today, line.dueOn);
  const lower = decimal(line.lowerValue);
  const upper = decimal(line.upperValue);
  const inSlot = new Map<LocalDate, number>();
  for (const reading of ordered(readings)) {
    const value = decimal(reading.value);
    if (value === null || LocalDate.isBefore(reading.asOf, line.startsOn) || LocalDate.isAfter(reading.asOf, last)) continue;
    inSlot.set(slotStart(cadence, reading.asOf), value);
  }
  let expected = 0;
  let observed = 0;
  let compliant = 0;
  for (let start = slotStart(cadence, line.startsOn); !LocalDate.isAfter(start, last); start = nextSlot(cadence, start)) {
    const value = inSlot.get(start);
    const ended = LocalDate.isBefore(LocalDate.addDays(nextSlot(cadence, start), -1), today);
    if (value === undefined) {
      if (ended) expected += 1;
      continue;
    }
    expected += 1;
    observed += 1;
    if (complies(line.bound, value, lower, upper)) compliant += 1;
  }
  const attainment = observed === 0 ? null : compliant / observed;
  const current = latest(readings)?.value ?? null;
  return { attainment, progress: attainment === null ? null : clamp(attainment), coverage: expected === 0 ? 0 : observed / expected, current };
}

function paceOf(line: ProgressLine, progress: number | null, today: LocalDate): Pace | null {
  if (!line.pace || progress === null || (line.direction !== 'increase' && line.direction !== 'decrease')) return null;
  const total = LocalDate.daysBetween(line.startsOn, line.dueOn);
  const elapsed = Math.min(Math.max(LocalDate.daysBetween(line.startsOn, today), 0), Math.max(total, 0));
  const expected = total <= 0 ? 1 : elapsed / total;
  if (progress > expected + PACE_MARGIN) return 'ahead';
  if (progress < expected - PACE_MARGIN) return 'behind';
  return 'on_pace';
}

/** The attainment, progress and coverage of one line from its Readings, as of `today`. */
export function lineProgress(line: ProgressLine, readings: readonly ProgressReading[], today: LocalDate): LineProgress {
  if (line.kind !== 'milestone' && line.kind !== 'binary' && line.direction === 'maintain') {
    return { id: line.id, ...maintainProgress(line, readings, today), pace: null };
  }
  const reading = latest(readings);
  let attainment: number | null = null;
  let current: string | null = null;
  if (reading !== null) {
    if (line.kind === 'binary') {
      if (reading.done !== null && reading.done !== undefined) attainment = reading.done ? 1 : 0;
    }
    else if (line.kind === 'milestone') {
      if (reading.milestonesDone) {
        const done = new Set(reading.milestonesDone);
        const total = line.milestones.reduce((sum, item) => sum + (decimal(item.weight) ?? 0), 0);
        const reached = line.milestones.filter(item => done.has(item.id)).reduce((sum, item) => sum + (decimal(item.weight) ?? 0), 0);
        attainment = total > 0 ? reached / total : null;
      }
    }
    else {
      const value = decimal(reading.value);
      const start = decimal(line.startValue);
      const target = decimal(line.targetValue);
      current = reading.value ?? null;
      if (value !== null && start !== null && target !== null && target !== start) attainment = (value - start) / (target - start);
    }
  }
  const progress = attainment === null ? null : clamp(attainment);
  return { id: line.id, attainment, progress, coverage: attainment === null ? 0 : 1, current, pace: paceOf(line, progress, today) };
}

/** A goal's progress: the weighted average of its active measured lines, with coverage. */
export function goalProgress(lines: readonly ProgressLine[], readingsOf: (lineId: string) => readonly ProgressReading[], today: LocalDate, derived: ReadonlyMap<string, LineProgress> = new Map()): GoalProgress {
  const measured = lines.map(line => ({ line, progress: derived.get(line.id) ?? lineProgress(line, readingsOf(line.id), today) }));
  const active = measured.filter(item => item.line.state === 'active');
  const weightOf = (line: ProgressLine) => Math.max(decimal(line.weight) ?? 0, 0);
  const total = active.reduce((sum, item) => sum + weightOf(item.line), 0);
  const counted = active.filter(item => item.progress.progress !== null);
  const measuredWeight = counted.reduce((sum, item) => sum + weightOf(item.line), 0);
  const value = counted.length === 0 || measuredWeight === 0
    ? null
    : counted.reduce((sum, item) => sum + weightOf(item.line) * item.progress.progress!, 0) / measuredWeight;
  const covered = counted.reduce((sum, item) => sum + weightOf(item.line) * (derived.get(item.line.id)?.coverage ?? 1), 0);
  return { value, coverage: total === 0 ? 0 : covered / total, lines: measured.map(item => item.progress) };
}
