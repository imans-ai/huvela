/**
 * Relationship Status. Pure.
 *
 * The relationship row stores only its record state (`draft`, `confirmed`, `cancelled`); the status
 * Timeline holds `active` from the start date and `ended` from the day after the last day. The
 * status on a date is computed from both, so nothing ever "activates": a confirmed hire with a
 * future start is a pre-hire until its first day and active from it, by the date alone. A person on
 * leave is active; the absence is an overlay another area supplies.
 */
import { LocalDate } from '../../../../../kernel/time';

export const RECORD_STATES = ['draft', 'confirmed', 'cancelled'] as const;
export type RecordState = (typeof RECORD_STATES)[number];

/** What the status Timeline holds. */
export const STATUS_VALUES = ['active', 'ended'] as const;
export type StatusValue = (typeof STATUS_VALUES)[number];

export const RELATIONSHIP_STATES = ['pre_hire', 'active', 'ended', 'cancelled'] as const;
export type RelationshipState = (typeof RELATIONSHIP_STATES)[number];

/** The status Timeline's reading on the date, as the computation needs it (half-open interval). */
export type StatusReading
  = | { readonly state: 'known'; readonly value: StatusValue; readonly from: LocalDate; readonly to: LocalDate | null }
    | { readonly state: 'unknown'; readonly knownFrom: LocalDate | null };

export interface ComputedStatus {
  readonly state: RelationshipState;
  /** First day of the state; `null` for a pre-hire (it holds since the record exists). */
  readonly from: LocalDate | null;
  /** Last day of the state (inclusive); `null` when it has no planned end. */
  readonly to: LocalDate | null;
}

/**
 * The status on a date.
 *
 * - A cancelled record is `cancelled`, whatever its Timeline holds.
 * - A draft, or a confirmed record before its first status row, is `pre_hire` until the day before
 *   the start.
 * - Otherwise the Timeline's value on the date: `active` (until the last day) or `ended`.
 */
export function statusOn(input: { recordState: RecordState; start: LocalDate; reading: StatusReading; cancelledOn?: LocalDate | null }): ComputedStatus {
  if (input.recordState === 'cancelled') return { state: 'cancelled', from: input.cancelledOn ?? null, to: null };
  const lastDay = (end: LocalDate | null) => (end === null ? null : LocalDate.addDays(end, -1));
  if (input.recordState === 'draft' || input.reading.state === 'unknown') {
    return { state: 'pre_hire', from: null, to: LocalDate.addDays(input.start, -1) };
  }
  const { value, from, to } = input.reading;
  return { state: value, from, to: lastDay(to) };
}

/**
 * "Active on D": confirmed, started on or before D and not ended before D. The same rule the
 * `activeOn` SQL predicate applies to the projected start and end dates.
 */
export function isActiveOn(input: { recordState: RecordState; start: LocalDate; end: LocalDate | null }, date: LocalDate): boolean {
  if (input.recordState !== 'confirmed') return false;
  if (LocalDate.compare(input.start, date) > 0) return false;
  return input.end === null || LocalDate.compare(date, input.end) <= 0;
}
