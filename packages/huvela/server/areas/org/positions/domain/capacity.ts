/**
 * The arithmetic of Positions (ADR 0017). Pure.
 *
 * - Full-time equivalents are exact decimal texts (`'1'`, `'0.5'`) counted here in ten-thousandths,
 *   never as floating point.
 * - A holding is one Assignment that references the Position over a half-open interval
 *   `[from, until)` (`until` `null`: open), with the holder's full-time equivalent.
 * - Several holders fit while the sum of their full-time equivalents on every day stays within the
 *   capacity; until the handover overlap date (inclusive) the limit is twice the capacity, so the
 *   leaving holder and the one taking over may both hold the slot for a while.
 * - "Filled" is derived from the holdings on a date; it is never stored.
 * - An Assignment's unit and Job always equal its Position's.
 */
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

/** One ten-thousandth of a full-time equivalent is the smallest unit counted. */
const UNIT = 10000;
const FTE = /^(?:0|[1-9]\d{0,2})(?:\.\d{1,4})?$/;

/** A full-time equivalent text in ten-thousandths; `null` when it is not a decimal of at most four places up to 999. */
export function fteUnits(text: string | number | null | undefined): number | null {
  if (text === null || text === undefined) return null;
  const value = String(text).trim().replace(',', '.');
  if (!FTE.test(value)) return null;
  const [whole = '0', fraction = ''] = value.split('.');
  return Number(whole) * UNIT + Number(fraction.padEnd(4, '0'));
}

/** Ten-thousandths as the canonical decimal text (`5000` → `'0.5'`, `10000` → `'1'`). */
export function fteText(units: number): string {
  const whole = Math.floor(units / UNIT);
  const fraction = String(units % UNIT).padStart(4, '0').replace(/0+$/, '');
  return fraction === '' ? String(whole) : `${whole}.${fraction}`;
}

/** A capacity as stored: a positive decimal of at most four places, up to 999 full-time equivalents. */
export function capacityText(value: string | number): string | null {
  const units = fteUnits(value);
  return units === null || units <= 0 ? null : fteText(units);
}

/** An Assignment that references a Position over `[from, until)`. */
export interface Holding {
  readonly relationshipId: Id;
  readonly from: LocalDate;
  /** First day it no longer holds; `null`: open. */
  readonly until: LocalDate | null;
  /** The holder's full-time equivalent (`'1'` when the contract states none). */
  readonly fte: string;
}

/** A half-open day interval. */
export interface DayInterval {
  readonly from: LocalDate;
  readonly until: LocalDate | null;
}

const covers = (interval: DayInterval, day: LocalDate) => interval.from <= day && (interval.until === null || day < interval.until);

const overlaps = (a: DayInterval, b: DayInterval) => (a.until === null || b.from < a.until) && (b.until === null || a.from < b.until);

/** The full-time equivalent counted for a holding; a text that cannot be read counts as one. */
const unitsOf = (holding: Holding) => fteUnits(holding.fte) ?? UNIT;

/** The holdings that cover a day, and the full-time equivalents they use. */
export function usedOn(holdings: readonly Holding[], day: LocalDate): { readonly holders: number; readonly used: number } {
  const covering = holdings.filter(holding => covers(holding, day));
  return { holders: new Set(covering.map(holding => holding.relationshipId)).size, used: covering.reduce((sum, holding) => sum + unitsOf(holding), 0) };
}

/** Where a Position stands on a day, from its holdings: derived, never stored. */
export type Occupancy = 'vacant' | 'partly_filled' | 'filled';

export function occupancyOn(holdings: readonly Holding[], capacity: string, day: LocalDate): Occupancy {
  const { used } = usedOn(holdings, day);
  if (used === 0) return 'vacant';
  return used >= (fteUnits(capacity) ?? UNIT) ? 'filled' : 'partly_filled';
}

/** The limit on a day: the capacity, or twice it until the handover overlap date (inclusive). */
export function limitOn(capacity: string, overlapUntil: LocalDate | null, day: LocalDate): number {
  const units = fteUnits(capacity) ?? 0;
  return overlapUntil !== null && day <= overlapUntil ? units * 2 : units;
}

/** The first day on which holdings exceed the limit, with what they use and the limit then. */
export interface CapacityExcess {
  readonly on: LocalDate;
  readonly used: string;
  readonly limit: string;
}

/**
 * Whether the holdings fit the capacity on every day of `interval`: the first day they do not, or
 * `null`. Sums change only where a holding starts or ends, or the day after the overlap date, so
 * those days and the interval's first day are the only ones checked.
 */
export function capacityExcess(input: {
  readonly holdings: readonly Holding[];
  readonly capacity: string;
  readonly overlapUntil: LocalDate | null;
  readonly interval: DayInterval;
}): CapacityExcess | null {
  const { holdings, capacity, overlapUntil, interval } = input;
  const days = new Set<LocalDate>([interval.from]);
  for (const holding of holdings) {
    if (covers(interval, holding.from)) days.add(holding.from);
    if (holding.until !== null && covers(interval, holding.until)) days.add(holding.until);
  }
  if (overlapUntil !== null) {
    const after = LocalDate.addDays(overlapUntil, 1);
    if (covers(interval, after)) days.add(after);
  }
  for (const day of [...days].sort()) {
    const { used } = usedOn(holdings, day);
    const limit = limitOn(capacity, overlapUntil, day);
    if (used > limit) return { on: day, used: fteText(used), limit: fteText(limit) };
  }
  return null;
}

/**
 * Whether one more holding fits: the other holders' holdings (the proposed holder's own earlier
 * holding of the same Position does not count twice) plus the proposed one, over its interval.
 */
export function holdingExcess(input: {
  readonly holdings: readonly Holding[];
  readonly proposed: Holding;
  readonly capacity: string;
  readonly overlapUntil: LocalDate | null;
}): CapacityExcess | null {
  const others = input.holdings.filter(holding => holding.relationshipId !== input.proposed.relationshipId || !overlaps(holding, input.proposed));
  return capacityExcess({
    holdings: [...others, input.proposed],
    capacity: input.capacity,
    overlapUntil: input.overlapUntil,
    interval: { from: input.proposed.from, until: input.proposed.until },
  });
}

/** The fields of an Assignment that differ from its Position's: none when it mirrors the Position. */
export function mismatchedFields(assignment: { readonly unitId: Id | null; readonly jobId: Id | null }, position: { readonly unitId: Id; readonly jobId: Id }): ('unitId' | 'jobId')[] {
  const fields: ('unitId' | 'jobId')[] = [];
  if (assignment.unitId !== null && assignment.unitId !== position.unitId) fields.push('unitId');
  if (assignment.jobId !== null && assignment.jobId !== position.jobId) fields.push('jobId');
  return fields;
}

/** Whether a Position in a state accepts a new holder; an existing holder stays through `frozen`. */
export function acceptsHolder(state: string, alreadyHolding: boolean): boolean {
  if (state === 'open') return true;
  return state === 'frozen' && alreadyHolding;
}

/** Holdings that reach a day or later: what stops a Position from closing on that day. */
export function holdingsFrom(holdings: readonly Holding[], day: LocalDate): Holding[] {
  return holdings.filter(holding => holding.until === null || holding.until > day);
}
