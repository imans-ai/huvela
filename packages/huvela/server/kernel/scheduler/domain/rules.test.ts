import { describe, expect, it } from 'vitest';
import { Duration } from '../../quantities';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../time';
import { MAX_WORK_ATTEMPTS, afterFailedAttempt, assertWorkKindName, dueInstant, lateness, nextTickAfter, nextTickRun, secondsUntil, tickFor, tickJitter, wakeUpKey } from './rules';

const at = (text: string) => Instant.parse(text);

describe('work kind names', () => {
  it('are <module>.<name>', () => {
    expect(() => assertWorkKindName('time-off.remindApprover')).not.toThrow();
    expect(() => assertWorkKindName('remind')).toThrow(/<module>\.<name>/);
    expect(() => assertWorkKindName('Time.remind')).toThrow(/<module>\.<name>/);
  });
});

describe('the tick', () => {
  it('runs once per Organization and hour, at a fixed offset of that Organization inside the hour', () => {
    const jitter = tickJitter('org-a');
    const tick = tickFor('org-a', at('2026-11-14T12:00:00.000Z'));
    expect(tick.hour).toBe('2026-11-14T12:00:00.000Z');
    expect(tick.idempotencyKey).toBe('huvela.scheduler.tick:org-a:2026-11-14T12');
    expect(tick.runAt).toBe(Instant.plus(at('2026-11-14T12:00:00.000Z'), jitter));
    // Any instant of the same hour names the same tick.
    expect(tickFor('org-a', at('2026-11-14T12:59:59.999Z'))).toEqual(tick);
    expect(tickFor('org-a', at('2026-11-14T13:00:00.000Z')).idempotencyKey).toBe('huvela.scheduler.tick:org-a:2026-11-14T13');
  });

  it('spreads Organizations over the first ten minutes of the hour', () => {
    const offsets = new Set<number>();
    for (let i = 0; i < 200; i += 1) {
      const seconds = tickJitter(`org-${i}`).toSeconds();
      expect(seconds).toBeGreaterThanOrEqual(0);
      expect(seconds).toBeLessThan(600);
      offsets.add(seconds);
    }
    expect(offsets.size).toBeGreaterThan(150);
    expect(tickJitter('org-a').toSeconds()).toBe(tickJitter('org-a').toSeconds());
  });
});

describe('the next tick', () => {
  it('is this hour\'s until it has run, then the next hour\'s', () => {
    const offset = tickJitter('org-a');
    const hour = at('2026-11-14T12:00:00.000Z');
    const thisRun = Instant.plus(hour, offset);
    const nextRun = Instant.plus(at('2026-11-14T13:00:00.000Z'), offset);
    expect(nextTickAfter('org-a', hour).runAt).toBe(nextRun);
    expect(nextTickRun('org-a', Instant.minus(thisRun, Duration.seconds(1)))).toBe(thisRun);
    expect(nextTickRun('org-a', thisRun)).toBe(nextRun);
  });
});

describe('job delays', () => {
  it('are rounded up, so that a job never runs before its instant', () => {
    const now = at('2026-11-14T12:00:00.000Z');
    expect(secondsUntil(now, at('2026-11-14T12:00:30.000Z'))).toBe(30);
    expect(secondsUntil(now, at('2026-11-14T12:00:30.200Z'))).toBe(31);
    expect(secondsUntil(now, at('2026-11-14T11:00:00.000Z'))).toBe(0);
  });
});

describe('wake-up keys', () => {
  it('are shared by every row due at the same instant of one Organization', () => {
    expect(wakeUpKey('org-a', at('2026-11-14T12:30:00.000Z'))).toBe('huvela.scheduler.wake:org-a:2026-11-14T12:30:00.000Z');
  });
});

describe('due instants', () => {
  it('are taken as given when they are instants', () => {
    expect(dueInstant(at('2026-11-14T12:30:00.000Z'))).toBe('2026-11-14T12:30:00.000Z');
  });

  it('are evaluated in the time zone of the place concerned for a local date and time', () => {
    const manaus = TimeZone.parse('America/Manaus'); // UTC-4
    const saoPaulo = TimeZone.parse('America/Sao_Paulo'); // UTC-3
    const date = LocalDate.parse('2026-11-20');
    expect(dueInstant({ date, timeZone: manaus })).toBe('2026-11-20T04:00:00.000Z');
    expect(dueInstant({ date, timeZone: saoPaulo })).toBe('2026-11-20T03:00:00.000Z');
    expect(dueInstant({ date, time: LocalTime.parse('09:00'), timeZone: saoPaulo })).toBe('2026-11-20T12:00:00.000Z');
  });
});

describe('lateness', () => {
  it('is reported once the work has missed its tick', () => {
    const due = at('2026-11-14T12:00:00.000Z');
    expect(lateness(due, at('2026-11-14T12:00:05.000Z'))).toBeNull();
    expect(lateness(due, at('2026-11-14T13:09:00.000Z'))).toBeNull();
    expect(lateness(due, at('2026-11-17T12:00:00.000Z'))?.toSeconds()).toBe(3 * 24 * 3600);
  });
});

describe('failed attempts', () => {
  it('are retried after a delay that doubles from a minute up to an hour, then given up', () => {
    const retryAfter = (attempt: number) => {
      const next = afterFailedAttempt(attempt);
      return next.giveUp ? 'give up' : next.retryAfter.toSeconds();
    };
    expect([1, 2, 3, 6, 7, 9].map(retryAfter)).toEqual([60, 120, 240, 1920, 3600, 3600]);
    expect(retryAfter(MAX_WORK_ATTEMPTS)).toBe('give up');
    expect(() => afterFailedAttempt(0)).toThrow(TypeError);
  });
});
