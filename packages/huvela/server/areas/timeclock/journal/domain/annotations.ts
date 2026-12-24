/**
 * Annotations of a punch, pure. An annotation never blocks a punch: it is information the treatment
 * program turns into findings. "Outside planned hours" is never one: it is a finding of `worktime`,
 * which knows the plan; the recorder does not.
 */
import { Duration } from '../../../../kernel/quantities';
import { Instant } from '../../../../kernel/time';

export const PUNCH_ANNOTATIONS = [
  'outside_zone', 'zone_unknown', 'unknown_device', 'clock_skew', 'clock_untrusted', 'status_not_active', 'probable_duplicate', 'device_zone_differs',
] as const;
export type PunchAnnotation = (typeof PUNCH_ANNOTATIONS)[number];

/** Two distinct taps closer than this are both kept; the second is marked a probable duplicate. */
export const DUPLICATE_WINDOW = Duration.seconds(120);

/** A device clock further than this from the server's is annotated (the claimed time is kept as is). */
export const CLOCK_SKEW_LIMIT = Duration.seconds(300);

export interface AnnotationFacts {
  readonly punchedAt: Instant;
  readonly recordedAt: Instant;
  /** The worker's previous punch on any Recorder, if any. */
  readonly previousPunchAt: Instant | null;
  /** The relationship's state on the punch's local date (`active` for an ordinary punch). */
  readonly relationshipState: string;
  /** The device's own clock reading sent with the punch, if any. */
  readonly deviceClock: Instant | null;
  /** The device's zone, when it sent one and it differs from the legal zone. */
  readonly deviceZoneDiffers: boolean;
  /** What the capture policy concluded about the place. */
  readonly zone: 'inside' | 'outside' | 'unknown' | 'not_evaluated';
}

const within = (a: Instant, b: Instant, limit: Duration) => {
  const seconds = Math.abs(Instant.durationBetween(a, b).toSeconds());
  return seconds < limit.toSeconds();
};

/** The annotations of a punch, sorted, without repeats. */
export function annotate(facts: AnnotationFacts): PunchAnnotation[] {
  const found = new Set<PunchAnnotation>();
  if (facts.previousPunchAt !== null && within(facts.previousPunchAt, facts.punchedAt, DUPLICATE_WINDOW)) found.add('probable_duplicate');
  if (facts.relationshipState !== 'active') found.add('status_not_active');
  if (facts.deviceClock !== null && !within(facts.deviceClock, facts.recordedAt, CLOCK_SKEW_LIMIT)) found.add('clock_skew');
  if (facts.deviceZoneDiffers) found.add('device_zone_differs');
  if (facts.zone === 'outside') found.add('outside_zone');
  if (facts.zone === 'unknown') found.add('zone_unknown');
  return [...found].sort();
}
