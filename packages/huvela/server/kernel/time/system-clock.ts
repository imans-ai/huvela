/**
 * The real clock. The only place in the layer that reads the system time; it lives outside
 * `domain/` because that is exactly what domain code must not do (ADR 0013).
 */
import type { Clock } from './domain/clock';
import { Instant } from './domain/values';

export const systemClock: Clock = {
  now: () => Instant.fromEpochMilliseconds(Date.now()),
};
