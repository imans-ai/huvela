/**
 * The outbox's pure rules: how event types and subscribers are named, and when a failed delivery
 * is tried again.
 */
import { Duration } from '../../quantities';

/** `<module>.<entity>.<past-tense>.v<n>`: the module that publishes, then what happened to what. */
const EVENT_TYPE = /^[a-z][a-z0-9-]*\.[a-z][a-zA-Z0-9-]*\.[a-z][a-zA-Z0-9-]*\.v[1-9][0-9]*$/;
const UNVERSIONED = /^[a-z][a-z0-9-]*\.[a-z][a-zA-Z0-9-]*\.[a-z][a-zA-Z0-9-]*(?:\.[^.]*)?$/;
const SUBSCRIBER = /^[a-z][a-z0-9-]*\.[a-z][a-zA-Z0-9-]*$/;

/**
 * Refuses an event type name that is not `<module>.<entity>.<past-tense>.v<n>`. The version is
 * mandatory: subscribers depend on the shape of `data`, so a new shape is a new type.
 */
export function assertEventTypeName(name: string): void {
  if (EVENT_TYPE.test(name)) return;
  if (UNVERSIONED.test(name)) {
    throw new TypeError(`An event type is versioned, <module>.<entity>.<past-tense>.v<n> with n from 1: "${name}"`);
  }
  throw new TypeError(`An event type is named <module>.<entity>.<past-tense>.v<n>, not "${name}"`);
}

/** Refuses a subscriber name that is not `<module>.<name>` (the reacting module first). */
export function assertSubscriberName(name: string): void {
  if (!SUBSCRIBER.test(name)) throw new TypeError(`A subscriber is named <module>.<name>, not "${name}"`);
}

/** Attempts a delivery gets before the outbox gives up and keeps it as failed. */
export const MAX_DELIVERY_ATTEMPTS = 10;
const FIRST_RETRY_SECONDS = 30;
const LONGEST_RETRY_SECONDS = 3600;

export type AfterFailure = { readonly giveUp: true } | { readonly giveUp: false; readonly retryAfter: Duration };

/**
 * What follows the `attempt`-th failed delivery (1 for the first): a retry after a delay that
 * doubles from thirty seconds up to an hour, or, after the last allowed attempt, giving up. Ten
 * attempts span about three hours, which outlasts a deploy or a short outage.
 */
export function afterFailedAttempt(attempt: number): AfterFailure {
  if (!Number.isSafeInteger(attempt) || attempt < 1) throw new TypeError(`An attempt is a whole number from 1, not ${attempt}`);
  if (attempt >= MAX_DELIVERY_ATTEMPTS) return { giveUp: true };
  const seconds = Math.min(FIRST_RETRY_SECONDS * 2 ** (attempt - 1), LONGEST_RETRY_SECONDS);
  return { giveUp: false, retryAfter: Duration.seconds(seconds) };
}
