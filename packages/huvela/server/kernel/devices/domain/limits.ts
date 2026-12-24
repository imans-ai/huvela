/**
 * Rate limits and the short lock of the identification ceremony. Pure: it reads the attempts
 * already recorded and says whether the next one may go ahead.
 *
 * Three limits, each a run of failures inside a window that, once long enough, locks for a while:
 *
 * - **At this Device, for this worker** (`device_worker`): five failed PINs or codes within fifteen
 *   minutes lock the worker at that Device for fifteen minutes. Another Device still works.
 * - **For this worker** (`worker`): ten failures within an hour, at any Devices, lock the worker on
 *   every Device for an hour. The browser and HR remain.
 * - **At this Device** (`device`): twenty failures within five minutes, of anyone and of codes
 *   nobody holds, make the Device refuse every identification for five minutes.
 *
 * A success clears the worker's runs; it does not clear the Device's. A lock starts a new run, so a
 * worker who waited it out has the full number of tries again. Refusals while locked are not
 * failures and never lengthen a lock. HR's reset of a PIN starts every run of that worker afresh
 * (`countsFrom`). A lock is never silent: the caller shows when it ends and the fallback.
 */
import { Duration } from '../../quantities';
import { Instant } from '../../time';

/** What one identification attempt came to, as recorded. */
export const ATTEMPT_OUTCOMES = ['identified', 'pin_set', 'wrong_pin', 'wrong_code', 'not_recognised', 'pin_not_set', 'no_code', 'locked', 'device_busy'] as const;
export type AttemptOutcome = (typeof ATTEMPT_OUTCOMES)[number];

/** Outcomes that count against the worker. */
const WORKER_FAILURES: ReadonlySet<AttemptOutcome> = new Set(['wrong_pin', 'wrong_code']);
/** Outcomes that count against the Device: the worker's, and identifiers nobody holds. */
const DEVICE_FAILURES: ReadonlySet<AttemptOutcome> = new Set(['wrong_pin', 'wrong_code', 'not_recognised']);
const SUCCESSES: ReadonlySet<AttemptOutcome> = new Set(['identified', 'pin_set']);

/** Where a lock applies. */
export const LOCK_SCOPES = ['device_worker', 'worker', 'device'] as const;
export type LockScope = (typeof LOCK_SCOPES)[number];

/** One limit: this many failures inside `window` lock for `lock`. */
export interface Limit {
  readonly failures: number;
  readonly window: Duration;
  readonly lock: Duration;
}

export const LIMITS: Readonly<Record<LockScope, Limit>> = {
  device_worker: { failures: 5, window: Duration.minutes(15), lock: Duration.minutes(15) },
  worker: { failures: 10, window: Duration.hours(1), lock: Duration.hours(1) },
  device: { failures: 20, window: Duration.minutes(5), lock: Duration.minutes(5) },
};

/** How far back the attempts of a scope must be read for `gate` to answer exactly. */
export function lookback(scope: LockScope): Duration {
  return Duration.seconds(LIMITS[scope].window.toSeconds() + LIMITS[scope].lock.toSeconds());
}

/** What else a worker can do when the kiosk refuses (never a silent refusal). */
export const FALLBACKS = ['another_device', 'browser', 'hr_records', 'ask_hr_for_code'] as const;
export type Fallback = (typeof FALLBACKS)[number];

/** One recorded attempt. */
export interface AttemptRecord {
  readonly at: Instant;
  readonly deviceId: string;
  /** `null` when the identifier named nobody. */
  readonly personId: string | null;
  readonly outcome: AttemptOutcome;
}

/** Whether the next attempt may go ahead, and how many failures are left before a lock. */
export type Gate
  = | { readonly state: 'open'; readonly attemptsLeft: number | null }
    | { readonly state: 'locked'; readonly scope: LockScope; readonly until: Instant; readonly fallback: readonly Fallback[] };

interface Run {
  /** When the run's lock ends, if it locked and the lock is the latest. */
  readonly lockedUntil: Instant | null;
  /** Failures of the current run still inside the window at `now`. */
  readonly running: number;
}

/** Walks one scope's attempts in order: failures build a run, a success (when it counts) clears it, a long enough run locks. */
function walk(attempts: readonly AttemptRecord[], limit: Limit, failure: ReadonlySet<AttemptOutcome>, clearsOnSuccess: boolean, now: Instant): Run {
  const sorted = [...attempts].sort((a, b) => Instant.compare(a.at, b.at));
  let run: Instant[] = [];
  let lockedUntil: Instant | null = null;
  for (const attempt of sorted) {
    if (clearsOnSuccess && SUCCESSES.has(attempt.outcome)) {
      run = [];
      continue;
    }
    if (!failure.has(attempt.outcome)) continue;
    const from = Instant.minus(attempt.at, limit.window);
    run = run.filter(at => Instant.isAfter(at, from));
    run.push(attempt.at);
    if (run.length >= limit.failures) {
      lockedUntil = Instant.plus(attempt.at, limit.lock);
      run = [];
    }
  }
  const from = Instant.minus(now, limit.window);
  return {
    lockedUntil: lockedUntil && Instant.isAfter(lockedUntil, now) ? lockedUntil : null,
    running: run.filter(at => Instant.isAfter(at, from)).length,
  };
}

const FALLBACK_OF: Readonly<Record<LockScope, readonly Fallback[]>> = {
  device_worker: ['another_device', 'browser', 'hr_records'],
  worker: ['browser', 'hr_records'],
  device: ['another_device', 'browser', 'hr_records'],
};

/** The fallback a refusal shows for a lock of `scope`. */
export function fallbackFor(scope: LockScope): readonly Fallback[] {
  return FALLBACK_OF[scope];
}

/**
 * Whether the next attempt at `deviceId` may go ahead: for a worker (`personId`), or before anyone
 * is known (`null`, the Device's own limit only). `attempts` holds the Device's attempts and the
 * worker's at every Device, at least as far back as `lookback` of each scope; `countsFrom` is when
 * HR last reset the worker's PIN (earlier attempts do not count against them).
 */
export function gate(input: {
  readonly now: Instant;
  readonly deviceId: string;
  readonly personId: string | null;
  readonly countsFrom?: Instant | null;
  readonly attempts: readonly AttemptRecord[];
}): Gate {
  const { now, deviceId, personId } = input;
  const atDevice = input.attempts.filter(attempt => attempt.deviceId === deviceId);
  const device = walk(atDevice, LIMITS.device, DEVICE_FAILURES, false, now);
  if (personId === null) {
    return device.lockedUntil ? { state: 'locked', scope: 'device', until: device.lockedUntil, fallback: fallbackFor('device') } : { state: 'open', attemptsLeft: null };
  }
  const countsFrom = input.countsFrom ?? null;
  const own = input.attempts.filter(attempt => attempt.personId === personId && (countsFrom === null || Instant.isAfter(attempt.at, countsFrom)));
  const worker = walk(own, LIMITS.worker, WORKER_FAILURES, true, now);
  if (worker.lockedUntil) return { state: 'locked', scope: 'worker', until: worker.lockedUntil, fallback: fallbackFor('worker') };
  const here = walk(own.filter(attempt => attempt.deviceId === deviceId), LIMITS.device_worker, WORKER_FAILURES, true, now);
  if (here.lockedUntil) return { state: 'locked', scope: 'device_worker', until: here.lockedUntil, fallback: fallbackFor('device_worker') };
  if (device.lockedUntil) return { state: 'locked', scope: 'device', until: device.lockedUntil, fallback: fallbackFor('device') };
  return {
    state: 'open',
    attemptsLeft: Math.min(LIMITS.worker.failures - worker.running, LIMITS.device_worker.failures - here.running),
  };
}
