/**
 * The scheduler's pure rules (ADR 0012): how Work Kinds are named, which tick an instant belongs
 * to and when it runs, when a due instant given as a local date falls, when work counts as late,
 * and when a failed attempt is tried again.
 */
import { Duration } from '../../quantities';
import { Instant, type LocalDate, LocalTime, type TimeZone } from '../../time';

/** The job that sweeps one Organization's due work every hour. */
export const TICK_JOB = 'huvela.scheduler.tick';
/** The job that wakes the scheduler up when a row falls due between ticks. */
export const WAKE_JOB = 'huvela.scheduler.wake';

const WORK_KIND = /^[a-z][a-z0-9-]*\.[a-z][a-zA-Z0-9-]*$/;

/** Refuses a Work Kind name that is not `<module>.<name>` (the owning module first). */
export function assertWorkKindName(name: string): void {
  if (!WORK_KIND.test(name)) throw new TypeError(`A Work Kind is named <module>.<name>, not "${name}"`);
}

// ---------------------------------------------------------------------------------------------
// The tick

const HOUR = Duration.hours(1);
/** Ticks of different Organizations are spread over this much of each hour. */
const JITTER_SECONDS = 600;

/**
 * The fixed offset of an Organization's tick inside each hour, from zero to ten minutes. It is a
 * hash of the Organization's id, so that a Host with many Organizations does not wake them all
 * at the top of the hour, and so that the offset never changes between processes.
 */
export function tickJitter(organizationId: string): Duration {
  let hash = 0x811c9dc5; // FNV-1a, 32 bits
  for (let i = 0; i < organizationId.length; i += 1) {
    hash ^= organizationId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return Duration.seconds(hash % JITTER_SECONDS);
}

function startOfHour(instant: Instant): Instant {
  return Instant.parse(`${instant.slice(0, 13)}:00:00.000Z`);
}

/** One Organization's tick for one hour. */
export interface Tick {
  /** The hour it belongs to (its first instant, UTC). */
  readonly hour: Instant;
  /** When it should run: the hour plus the Organization's offset. */
  readonly runAt: Instant;
  /** One job per Organization and hour, however many processes ask for it. */
  readonly idempotencyKey: string;
}

/** The tick of the hour that contains `now`. */
export function tickFor(organizationId: string, now: Instant): Tick {
  const hour = startOfHour(now);
  return {
    hour,
    runAt: Instant.plus(hour, tickJitter(organizationId)),
    idempotencyKey: `${TICK_JOB}:${organizationId}:${hour.slice(0, 13)}`,
  };
}

/** The tick of the hour after the one that contains `now`. */
export function nextTickAfter(organizationId: string, now: Instant): Tick {
  return tickFor(organizationId, Instant.plus(startOfHour(now), HOUR));
}

/** One wake-up job per Organization and due instant, shared by every row due then. */
export function wakeUpKey(organizationId: string, dueAt: Instant): string {
  return `${WAKE_JOB}:${organizationId}:${dueAt}`;
}

/**
 * The delay of a job meant to run at `at`: whole seconds from `now`, rounded up so that the job
 * never runs before `at`, and never less than zero.
 */
export function secondsUntil(now: Instant, at: Instant): number {
  return Math.max(0, Math.ceil((Instant.toEpochMilliseconds(at) - Instant.toEpochMilliseconds(now)) / 1000));
}

/** When the next tick of an Organization runs: this hour's, if it has not run yet, else the next hour's. */
export function nextTickRun(organizationId: string, now: Instant): Instant {
  const current = tickFor(organizationId, now);
  return Instant.isAfter(current.runAt, now) ? current.runAt : nextTickAfter(organizationId, now).runAt;
}

// ---------------------------------------------------------------------------------------------
// Due instants and lateness

/**
 * When work falls due: an instant, or a local date (and time, by default the start of the day) in
 * the time zone of the Legal Entity or Establishment concerned. A wall-clock time the zone skips
 * moves forward; one it repeats takes the first occurrence.
 */
export type DueAt = Instant | { readonly date: LocalDate; readonly time?: LocalTime; readonly timeZone: TimeZone };

export function dueInstant(due: DueAt): Instant {
  if (typeof due === 'string') return Instant.parse(due);
  return Instant.fromLocal(due.date, due.time ?? LocalTime.midnight, due.timeZone, 'compatible');
}

/**
 * Work runs late when it missed the tick that should have run it: more than two hours after it
 * fell due (an hour between ticks, the ten-minute spread and a margin). Returns how late, or
 * `null` when it runs on time. A late handler collapses what piled up (one reminder, not one per
 * missed day) and reports a missed deadline as missed instead of acting as if it were on time.
 */
export function lateness(dueAt: Instant, now: Instant): Duration | null {
  const late = Instant.durationBetween(dueAt, now);
  return late.compare(Duration.hours(2)) > 0 ? late : null;
}

// ---------------------------------------------------------------------------------------------
// Failures

/** Attempts a row gets before the scheduler gives up and keeps it as failed. */
export const MAX_WORK_ATTEMPTS = 10;
const FIRST_RETRY_SECONDS = 60;
const LONGEST_RETRY_SECONDS = 3600;

export type AfterFailure = { readonly giveUp: true } | { readonly giveUp: false; readonly retryAfter: Duration };

/**
 * What follows the `attempt`-th failed run (1 for the first): a retry after a delay that doubles
 * from a minute up to an hour, or giving up after the last allowed attempt (about five hours in
 * all, which outlasts a deploy or a short outage).
 */
export function afterFailedAttempt(attempt: number): AfterFailure {
  if (!Number.isSafeInteger(attempt) || attempt < 1) throw new TypeError(`An attempt is a whole number from 1, not ${attempt}`);
  if (attempt >= MAX_WORK_ATTEMPTS) return { giveUp: true };
  const seconds = Math.min(FIRST_RETRY_SECONDS * 2 ** (attempt - 1), LONGEST_RETRY_SECONDS);
  return { giveUp: false, retryAfter: Duration.seconds(seconds) };
}
