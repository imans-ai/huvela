import { describe, expect, it } from 'vitest';
import { Duration } from '../../quantities';
import { Instant } from '../../time';
import { type AttemptOutcome, type AttemptRecord, LIMITS, gate, lookback } from './limits';

const NOW = Instant.parse('2026-11-14T12:00:00Z');
const ago = (minutes: number) => Instant.minus(NOW, Duration.minutes(minutes));
const KIOSK = 'kiosk-a';
const OTHER = 'kiosk-b';
const ANA = 'person-ana';

const attempt = (minutesAgo: number, outcome: AttemptOutcome, deviceId = KIOSK, personId: string | null = ANA): AttemptRecord => ({
  at: ago(minutesAgo),
  deviceId,
  personId,
  outcome,
});

/** `count` failures one minute apart, the last `lastMinutesAgo` minutes ago. */
const failures = (count: number, lastMinutesAgo: number, deviceId = KIOSK, outcome: AttemptOutcome = 'wrong_pin') =>
  Array.from({ length: count }, (_, index) => attempt(lastMinutesAgo + count - 1 - index, outcome, deviceId));

describe('the lock of a worker at one Device', () => {
  it('is open with five tries, and counts down with each failure', () => {
    expect(gate({ now: NOW, deviceId: KIOSK, personId: ANA, attempts: [] })).toEqual({ state: 'open', attemptsLeft: 5 });
    expect(gate({ now: NOW, deviceId: KIOSK, personId: ANA, attempts: failures(3, 1) })).toEqual({ state: 'open', attemptsLeft: 2 });
  });

  it('locks after five failures within fifteen minutes, for fifteen minutes from the fifth, with another Device as a fallback', () => {
    const verdict = gate({ now: NOW, deviceId: KIOSK, personId: ANA, attempts: failures(5, 2) });
    expect(verdict).toEqual({
      state: 'locked',
      scope: 'device_worker',
      until: Instant.plus(ago(2), LIMITS.device_worker.lock),
      fallback: ['another_device', 'browser', 'hr_records'],
    });
  });

  it('does not lock the worker at another Device', () => {
    expect(gate({ now: NOW, deviceId: OTHER, personId: ANA, attempts: failures(5, 2) })).toEqual({ state: 'open', attemptsLeft: 5 });
  });

  it('releases after the lock, with the full number of tries again', () => {
    expect(gate({ now: NOW, deviceId: KIOSK, personId: ANA, attempts: failures(5, 16) })).toEqual({ state: 'open', attemptsLeft: 5 });
  });

  it('does not count failures spread wider than the window', () => {
    const spread = [attempt(50, 'wrong_pin'), attempt(40, 'wrong_pin'), attempt(30, 'wrong_pin'), attempt(20, 'wrong_pin'), attempt(1, 'wrong_pin')];
    expect(gate({ now: NOW, deviceId: KIOSK, personId: ANA, attempts: spread })).toMatchObject({ state: 'open', attemptsLeft: 4 });
  });

  it('is cleared by a success, and refusals while locked never lengthen the lock', () => {
    expect(gate({ now: NOW, deviceId: KIOSK, personId: ANA, attempts: [...failures(4, 3), attempt(2, 'identified'), attempt(1, 'wrong_pin')] }))
      .toEqual({ state: 'open', attemptsLeft: 4 });
    const locked = [...failures(5, 10), attempt(4, 'locked'), attempt(1, 'locked')];
    expect(gate({ now: NOW, deviceId: KIOSK, personId: ANA, attempts: locked })).toMatchObject({ state: 'locked', until: Instant.plus(ago(10), LIMITS.device_worker.lock) });
  });

  it('counts a wrong one-time code like a wrong PIN', () => {
    expect(gate({ now: NOW, deviceId: KIOSK, personId: ANA, attempts: failures(5, 1, KIOSK, 'wrong_code') })).toMatchObject({ state: 'locked', scope: 'device_worker' });
  });

  it('starts afresh from a reset by HR', () => {
    expect(gate({ now: NOW, deviceId: KIOSK, personId: ANA, countsFrom: ago(1), attempts: failures(5, 2) })).toEqual({ state: 'open', attemptsLeft: 5 });
  });
});

describe('the lock of a worker on every Device', () => {
  it('locks after ten failures within an hour across Devices, leaving the browser and HR', () => {
    const across = [...failures(4, 40, KIOSK), ...failures(4, 20, OTHER), ...failures(2, 1, 'kiosk-c')];
    const verdict = gate({ now: NOW, deviceId: 'kiosk-d', personId: ANA, attempts: across });
    expect(verdict).toEqual({ state: 'locked', scope: 'worker', until: Instant.plus(ago(1), LIMITS.worker.lock), fallback: ['browser', 'hr_records'] });
  });

  it('says how many tries are left before the nearer lock', () => {
    const across = [...failures(4, 40, KIOSK), ...failures(4, 20, OTHER), ...failures(1, 1, 'kiosk-c')];
    expect(gate({ now: NOW, deviceId: 'kiosk-c', personId: ANA, attempts: across })).toEqual({ state: 'open', attemptsLeft: 1 });
  });
});

describe('the limit of a Device', () => {
  const crowd = (count: number, lastMinutesAgo: number) => Array.from({ length: count }, (_, index) => ({
    ...attempt(lastMinutesAgo, index % 2 === 0 ? 'not_recognised' : 'wrong_pin', KIOSK, index % 2 === 0 ? null : `person-${index}`),
  }));

  it('refuses everyone for five minutes after twenty failures within five minutes, codes nobody holds included', () => {
    expect(gate({ now: NOW, deviceId: KIOSK, personId: null, attempts: crowd(19, 1) })).toEqual({ state: 'open', attemptsLeft: null });
    expect(gate({ now: NOW, deviceId: KIOSK, personId: null, attempts: crowd(20, 1) }))
      .toEqual({ state: 'locked', scope: 'device', until: Instant.plus(ago(1), LIMITS.device.lock), fallback: ['another_device', 'browser', 'hr_records'] });
    expect(gate({ now: NOW, deviceId: KIOSK, personId: ANA, attempts: crowd(20, 1) })).toMatchObject({ state: 'locked', scope: 'device' });
  });

  it('is not cleared by someone\'s success, and releases after five minutes', () => {
    expect(gate({ now: NOW, deviceId: KIOSK, personId: null, attempts: [...crowd(20, 2), attempt(1, 'identified')] })).toMatchObject({ state: 'locked' });
    expect(gate({ now: NOW, deviceId: KIOSK, personId: null, attempts: crowd(20, 6) })).toEqual({ state: 'open', attemptsLeft: null });
  });
});

describe('how far back the attempts are read', () => {
  it('covers a window and a lock of each scope', () => {
    expect(lookback('worker').toSeconds()).toBe(2 * 3600);
    expect(lookback('device_worker').toSeconds()).toBe(30 * 60);
    expect(lookback('device').toSeconds()).toBe(10 * 60);
  });
});
