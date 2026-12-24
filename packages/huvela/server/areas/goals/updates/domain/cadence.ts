/**
 * The update cadence of a goal: its slots, whether one is owed now, and Stale. Pure.
 *
 * - Slots come from the cycle's cadence in the cycle's time zone: `weekly` from Monday, `biweekly`
 *   two weeks from the Monday of the cycle's first week, `monthly` the calendar month; `none` has no
 *   slot. A goal's slots run from the one its activation (or start, if later) falls in to its due
 *   date (or the end of the cycle, or of the owner's relationship, if earlier); the last one ends
 *   there.
 * - An update is **owed** in the current slot while no update in it (or later) declared a status.
 * - A goal is **Stale** when its last expected slot plus the grace period passed with no update
 *   declaring a status from that slot's start on. A slot in which the owner was away for all of it
 *   is not expected.
 */
import { LocalDate } from '../../../../kernel/time';
import type { UpdateCadence } from '../../cycles/domain/cycle';

export interface Slot {
  readonly start: LocalDate;
  /** The last day of the slot, inclusive. */
  readonly end: LocalDate;
}

/** A whole-day absence, its last day inclusive (`null`: nobody knows when it ends). */
export interface AwayInterval {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

export interface CadenceInput {
  readonly cadence: UpdateCadence;
  readonly graceDays: number;
  /** The cycle's first day: what `biweekly` slots are counted from. */
  readonly anchor: LocalDate;
  /** The first day updates are expected: the goal's activation, or its start if later. */
  readonly from: LocalDate;
  /** The last day updates are expected. */
  readonly until: LocalDate;
  readonly today: LocalDate;
}

const monday = (date: LocalDate) => LocalDate.addDays(date, 1 - LocalDate.dayOfWeek(date));

/** The slot of a cadence a date falls in; `null` for `none`. */
export function slotOf(cadence: UpdateCadence, anchor: LocalDate, date: LocalDate): Slot | null {
  if (cadence === 'none') return null;
  if (cadence === 'monthly') return { start: LocalDate.startOfMonth(date), end: LocalDate.endOfMonth(date) };
  if (cadence === 'weekly') {
    const start = monday(date);
    return { start, end: LocalDate.addDays(start, 6) };
  }
  const first = monday(anchor);
  const offset = Math.floor(LocalDate.daysBetween(first, date) / 14) * 14;
  const start = LocalDate.addDays(first, offset);
  return { start, end: LocalDate.addDays(start, 13) };
}

/** The slot after one. */
export function slotAfter(cadence: UpdateCadence, anchor: LocalDate, slot: Slot): Slot | null {
  return slotOf(cadence, anchor, LocalDate.addDays(slot.end, 1));
}

/** The goal's slots from `from` to `until`, the last one cut at `until`. */
export function slotsOf(input: Pick<CadenceInput, 'cadence' | 'anchor' | 'from' | 'until'>): Slot[] {
  const out: Slot[] = [];
  if (LocalDate.isAfter(input.from, input.until)) return out;
  for (let slot = slotOf(input.cadence, input.anchor, input.from); slot && !LocalDate.isAfter(slot.start, input.until); slot = slotAfter(input.cadence, input.anchor, slot)) {
    out.push({ start: slot.start, end: LocalDate.min(slot.end, input.until) });
  }
  return out;
}

/** The slots whose end plus the grace period has passed, oldest first. */
export function lapsedSlots(input: CadenceInput): Slot[] {
  return slotsOf(input).filter(slot => LocalDate.isBefore(LocalDate.addDays(slot.end, input.graceDays), input.today));
}

/** The slot today falls in, while updates are expected; `null` otherwise. */
export function currentSlot(input: CadenceInput): Slot | null {
  if (LocalDate.isBefore(input.today, input.from) || LocalDate.isAfter(input.today, input.until)) return null;
  const slot = slotOf(input.cadence, input.anchor, input.today);
  return slot ? { start: slot.start, end: LocalDate.min(slot.end, input.until) } : null;
}

/** Whether a status was declared in a slot or after it. */
export const declaredSince = (slot: Slot, statusDates: readonly LocalDate[]): boolean =>
  statusDates.some(date => !LocalDate.isBefore(date, slot.start));

/** Whether the absences cover every day of a slot (back-to-back absences are joined). */
export function fullyAway(slot: Slot, absences: readonly AwayInterval[]): boolean {
  const sorted = [...absences].sort((a, b) => LocalDate.compare(a.from, b.from));
  let covered = LocalDate.addDays(slot.start, -1);
  for (const absence of sorted) {
    if (LocalDate.isAfter(absence.from, LocalDate.addDays(covered, 1))) break;
    if (absence.to === null) return true;
    covered = LocalDate.max(covered, absence.to);
  }
  return !LocalDate.isBefore(covered, slot.end);
}

/**
 * Whether a goal is Stale: its last expected lapsed slot (skipping the slots `away` says the owner
 * was away for) has no status declared from its start on. `lapsed` is `lapsedSlots(…)`.
 */
export function isStale(lapsed: readonly Slot[], statusDates: readonly LocalDate[], away: (slot: Slot) => boolean): boolean {
  for (let index = lapsed.length - 1; index >= 0; index -= 1) {
    const slot = lapsed[index]!;
    if (away(slot)) continue;
    return !declaredSince(slot, statusDates);
  }
  return false;
}
