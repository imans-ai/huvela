/**
 * The annotations of a punch, pure: information that never blocks a punch. The duplicate window and
 * the clock skew limit are boundaries; "outside planned hours" is not one.
 */
import { describe, expect, it } from 'vitest';
import { Instant } from '../../../../kernel/time';
import { type AnnotationFacts, CLOCK_SKEW_LIMIT, DUPLICATE_WINDOW, PUNCH_ANNOTATIONS, annotate } from './annotations';

const at = (text: string) => Instant.parse(`2026-11-12T${text}.000Z`);

const ordinary: AnnotationFacts = {
  punchedAt: at('11:00:00'),
  recordedAt: at('11:00:00'),
  previousPunchAt: null,
  relationshipState: 'active',
  deviceClock: null,
  deviceZoneDiffers: false,
  zone: 'not_evaluated',
};

describe('annotate', () => {
  it('annotates nothing for an ordinary punch', () => {
    expect(annotate(ordinary)).toEqual([]);
  });

  it('marks a second tap inside the duplicate window and not at its edge', () => {
    expect(DUPLICATE_WINDOW.toSeconds()).toBe(120);
    expect(annotate({ ...ordinary, previousPunchAt: at('10:58:01') })).toEqual(['probable_duplicate']);
    expect(annotate({ ...ordinary, previousPunchAt: at('10:58:00') })).toEqual([]);
    expect(annotate({ ...ordinary, previousPunchAt: at('11:00:00') })).toEqual(['probable_duplicate']);
  });

  it('marks a device clock further from the server than the skew limit, in either direction, and keeps nothing else about it', () => {
    expect(CLOCK_SKEW_LIMIT.toSeconds()).toBe(300);
    expect(annotate({ ...ordinary, deviceClock: at('11:04:59') })).toEqual([]);
    expect(annotate({ ...ordinary, deviceClock: at('11:05:00') })).toEqual(['clock_skew']);
    expect(annotate({ ...ordinary, deviceClock: at('10:54:00') })).toEqual(['clock_skew']);
  });

  it('marks a relationship that was not active on the day, and a device in another zone', () => {
    expect(annotate({ ...ordinary, relationshipState: 'pre_hire' })).toEqual(['status_not_active']);
    expect(annotate({ ...ordinary, relationshipState: 'ended' })).toEqual(['status_not_active']);
    expect(annotate({ ...ordinary, deviceZoneDiffers: true })).toEqual(['device_zone_differs']);
  });

  it('marks the place only when a zone was evaluated', () => {
    expect(annotate({ ...ordinary, zone: 'inside' })).toEqual([]);
    expect(annotate({ ...ordinary, zone: 'outside' })).toEqual(['outside_zone']);
    expect(annotate({ ...ordinary, zone: 'unknown' })).toEqual(['zone_unknown']);
  });

  it('returns each annotation once, sorted, and only known ones', () => {
    const found = annotate({
      ...ordinary, previousPunchAt: at('10:59:30'), relationshipState: 'ended', deviceClock: at('12:00:00'), deviceZoneDiffers: true, zone: 'outside',
    });
    expect(found).toEqual(['clock_skew', 'device_zone_differs', 'outside_zone', 'probable_duplicate', 'status_not_active']);
    expect(found.every(item => PUNCH_ANNOTATIONS.includes(item))).toBe(true);
    expect(PUNCH_ANNOTATIONS).not.toContain('outside_planned_hours');
  });
});
