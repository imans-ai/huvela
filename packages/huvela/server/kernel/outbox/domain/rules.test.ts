import { describe, expect, it } from 'vitest';
import { Duration } from '../../quantities';
import { MAX_DELIVERY_ATTEMPTS, afterFailedAttempt, assertEventTypeName, assertSubscriberName } from './rules';

describe('event type names', () => {
  it('accept <module>.<entity>.<past-tense>.v<n>', () => {
    expect(() => assertEventTypeName('people.employment.started.v1')).not.toThrow();
    expect(() => assertEventTypeName('time-off.request.approved.v12')).not.toThrow();
    expect(() => assertEventTypeName('custom-fields.fieldValue.changed.v2')).not.toThrow();
  });

  it('refuse a name without a version', () => {
    expect(() => assertEventTypeName('people.employment.started')).toThrow(/versioned/);
    expect(() => assertEventTypeName('people.employment.started.v0')).toThrow(/versioned/);
    expect(() => assertEventTypeName('people.employment.started.version1')).toThrow(/versioned/);
  });

  it('refuse a name that is not module, entity and event', () => {
    expect(() => assertEventTypeName('employment.started.v1')).toThrow(/<module>.<entity>.<past-tense>.v<n>/);
    expect(() => assertEventTypeName('People.employment.started.v1')).toThrow(/<module>.<entity>.<past-tense>.v<n>/);
    expect(() => assertEventTypeName('people.employment.start ed.v1')).toThrow(/<module>.<entity>.<past-tense>.v<n>/);
  });
});

describe('subscriber names', () => {
  it('are <module>.<name>', () => {
    expect(() => assertSubscriberName('notifications.onApprovalResolved')).not.toThrow();
    expect(() => assertSubscriberName('onApprovalResolved')).toThrow(/<module>.<name>/);
    expect(() => assertSubscriberName('notifications.on approval')).toThrow(/<module>.<name>/);
  });
});

describe('retries after a failed attempt', () => {
  it('back off from thirty seconds, doubling, up to an hour', () => {
    const delays = Array.from({ length: MAX_DELIVERY_ATTEMPTS - 1 }, (_, index) => {
      const next = afterFailedAttempt(index + 1);
      if (next.giveUp) throw new Error(`gave up after ${index + 1}`);
      return next.retryAfter.toSeconds();
    });
    expect(delays).toEqual([30, 60, 120, 240, 480, 960, 1920, 3600, 3600]);
  });

  it('give up after the tenth attempt', () => {
    expect(MAX_DELIVERY_ATTEMPTS).toBe(10);
    expect(afterFailedAttempt(10)).toEqual({ giveUp: true });
    expect(afterFailedAttempt(11)).toEqual({ giveUp: true });
  });

  it('refuse an attempt number that is not a positive whole number', () => {
    expect(() => afterFailedAttempt(0)).toThrow(TypeError);
    expect(() => afterFailedAttempt(1.5)).toThrow(TypeError);
  });

  it('return the delay as a Duration', () => {
    const first = afterFailedAttempt(1);
    expect(first.giveUp ? null : first.retryAfter.equals(Duration.seconds(30))).toBe(true);
  });
});
