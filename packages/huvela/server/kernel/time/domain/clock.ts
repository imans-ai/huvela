/**
 * The clock seam (ADR 0013): pure functions receive `now` or a resolved date as an argument;
 * entry points take it from the clock in their request context. "Today" always needs a zone.
 */
import type { Duration } from '../../quantities';
import { Instant, type LocalDate, type TimeZone } from './values';

export interface Clock {
  now(): Instant;
}

/** A clock that always reads `at`. */
export function fixedClock(at: Instant): Clock {
  return { now: () => at };
}

/** A clock a test moves by hand. */
export interface ManualClock extends Clock {
  set(at: Instant): void;
  advance(by: Duration): void;
}

export function manualClock(start: Instant): ManualClock {
  let current = start;
  return {
    now: () => current,
    set: (at) => {
      current = at;
    },
    advance: (by) => {
      current = Instant.plus(current, by);
    },
  };
}

/** The date it is in `zone` at the clock's current instant. */
export function today(clock: Clock, zone: TimeZone): LocalDate {
  return Instant.inZone(clock.now(), zone).date;
}
