import { describe, expect, it } from 'vitest';
import { HuvelaError } from '../../errors';
import { Duration } from '../../quantities';
import { Instant, LocalDate, LocalTime, TimeZone, fixedClock, manualClock, today } from '..';

const d = LocalDate.parse;
const i = Instant.parse;
const t = LocalTime.parse;
const saoPaulo = TimeZone.parse('America/Sao_Paulo');
const manaus = TimeZone.parse('America/Manaus');
const lisbon = TimeZone.parse('Europe/Lisbon');

describe('LocalDate', () => {
  it('reads valid dates and refuses impossible ones', () => {
    expect(d('2024-02-29')).toBe('2024-02-29');
    for (const text of ['2025-02-29', '2026-13-01', '2026-04-31', '2026-1-01', '0000-01-01', '26-11-14', '2026-11-14T00:00']) {
      expect(() => d(text), text).toThrow(HuvelaError);
    }
    expect(LocalDate.is('2025-02-29')).toBe(false);
    expect(LocalDate.is('2025-02-28')).toBe(true);
  });

  it('adds days across month and year ends', () => {
    expect(LocalDate.addDays(d('2026-01-31'), 1)).toBe('2026-02-01');
    expect(LocalDate.addDays(d('2026-12-31'), 1)).toBe('2027-01-01');
    expect(LocalDate.addDays(d('2024-02-28'), 1)).toBe('2024-02-29');
    expect(LocalDate.addDays(d('2025-02-28'), 1)).toBe('2025-03-01');
    expect(LocalDate.addDays(d('2026-03-01'), -1)).toBe('2026-02-28');
    expect(LocalDate.addDays(d('2026-11-14'), 365)).toBe('2027-11-14');
  });

  it('adds months and years, clamping to the last day of a shorter month', () => {
    expect(LocalDate.addMonths(d('2026-01-31'), 1)).toBe('2026-02-28');
    expect(LocalDate.addMonths(d('2024-01-31'), 1)).toBe('2024-02-29');
    expect(LocalDate.addMonths(d('2026-03-31'), -1)).toBe('2026-02-28');
    expect(LocalDate.addMonths(d('2026-11-30'), 3)).toBe('2027-02-28');
    expect(LocalDate.addMonths(d('2026-05-15'), -17)).toBe('2024-12-15');
    expect(LocalDate.addYears(d('2024-02-29'), 1)).toBe('2025-02-28');
    expect(LocalDate.addYears(d('2024-02-29'), 4)).toBe('2028-02-29');
  });

  it('counts days between dates across leap years', () => {
    expect(LocalDate.daysBetween(d('2024-01-01'), d('2025-01-01'))).toBe(366);
    expect(LocalDate.daysBetween(d('2025-01-01'), d('2026-01-01'))).toBe(365);
    expect(LocalDate.daysBetween(d('2026-11-14'), d('2026-11-01'))).toBe(-13);
    expect(LocalDate.daysBetween(d('1900-02-28'), d('1900-03-01'))).toBe(1);
    expect(LocalDate.daysBetween(d('2000-02-28'), d('2000-03-01'))).toBe(2);
  });

  it('knows the day of the week and the month bounds', () => {
    expect(LocalDate.dayOfWeek(d('2026-11-14'))).toBe(6);
    expect(LocalDate.dayOfWeek(d('1970-01-01'))).toBe(4);
    expect(LocalDate.dayOfWeek(d('1969-12-29'))).toBe(1);
    expect(LocalDate.endOfMonth(d('2024-02-10'))).toBe('2024-02-29');
    expect(LocalDate.startOfMonth(d('2024-02-10'))).toBe('2024-02-01');
    expect(LocalDate.compare(d('2026-01-02'), d('2026-01-10'))).toBe(-1);
    expect(LocalDate.max(d('2026-01-02'), d('2026-01-10'))).toBe('2026-01-10');
  });

  it('parses from the wire with a zod schema', () => {
    expect(LocalDate.schema.parse('2026-11-14')).toBe('2026-11-14');
    expect(LocalDate.schema.safeParse('2026-02-30').success).toBe(false);
  });
});

describe('LocalTime', () => {
  it('reads a time of day and writes it with seconds', () => {
    expect(t('22:00')).toBe('22:00:00');
    expect(t('05:30:15.250')).toBe('05:30:15');
    expect(LocalTime.secondOfDay(t('00:52:30'))).toBe(3150);
    for (const text of ['24:00', '12:60', '7:00', 'noon']) expect(() => t(text), text).toThrow(HuvelaError);
  });
});

describe('Instant', () => {
  it('normalises any offset to UTC with milliseconds', () => {
    expect(i('2026-11-14T10:05:00-03:00')).toBe('2026-11-14T13:05:00.000Z');
    expect(i('2026-11-14T13:05Z')).toBe('2026-11-14T13:05:00.000Z');
    expect(i('2026-11-14 13:05:00.123456+00')).toBe('2026-11-14T13:05:00.123Z');
    expect(i('2026-11-14T23:30:00-0300')).toBe('2026-11-15T02:30:00.000Z');
    expect(Instant.fromEpochMilliseconds(0)).toBe('1970-01-01T00:00:00.000Z');
    expect(Instant.toEpochMilliseconds(i('1969-12-31T23:59:59.999Z'))).toBe(-1);
    for (const text of ['2026-11-14T13:05:00', '2026-11-14', 'yesterday']) expect(() => i(text), text).toThrow(HuvelaError);
    expect(Instant.is('2026-11-14T13:05:00.000Z')).toBe(true);
    expect(Instant.is('2026-11-14T13:05:00Z')).toBe(false);
  });

  it('adds durations and measures elapsed time', () => {
    const start = i('2026-11-14T22:00:00Z');
    expect(Instant.plus(start, Duration.of({ minutes: 52, seconds: 30 }))).toBe('2026-11-14T22:52:30.000Z');
    expect(Instant.minus(start, Duration.hours(23))).toBe('2026-11-13T23:00:00.000Z');
    expect(Instant.durationBetween(start, i('2026-11-15T05:00:00.900Z')).toSeconds()).toBe(25_200);
    expect(Instant.compare(start, i('2026-11-14T19:00:00-03:00'))).toBe(0);
  });

  it('shows the wall clock of a zone', () => {
    expect(Instant.inZone(i('2026-11-15T02:30:00Z'), saoPaulo)).toEqual({ date: '2026-11-14', time: '23:30:00', offsetSeconds: -10_800 });
    expect(Instant.inZone(i('2026-11-15T02:30:00Z'), manaus)).toEqual({ date: '2026-11-14', time: '22:30:00', offsetSeconds: -14_400 });
  });

  describe('across time-zone transitions', () => {
    // Lisbon moves from UTC+0 to UTC+1 at 01:00 on 2026-03-29 and back at 02:00 on 2026-10-25.
    it('makes a spring-forward day 23 hours and a fall-back day 25 hours long', () => {
      const length = (date: string) => Instant.durationBetween(
        Instant.startOfDay(d(date), lisbon),
        Instant.startOfDay(LocalDate.addDays(d(date), 1), lisbon),
      );
      expect(length('2026-03-29').equals(Duration.hours(23))).toBe(true);
      expect(length('2026-10-25').equals(Duration.hours(25))).toBe(true);
      expect(length('2026-11-14').equals(Duration.hours(24))).toBe(true);
    });

    it('resolves a skipped wall-clock time', () => {
      expect(Instant.fromLocal(d('2026-03-29'), t('01:30'), lisbon)).toBe('2026-03-29T01:30:00.000Z');
      expect(Instant.inZone(Instant.fromLocal(d('2026-03-29'), t('01:30'), lisbon), lisbon).time).toBe('02:30:00');
      expect(Instant.fromLocal(d('2026-03-29'), t('01:30'), lisbon, 'earlier')).toBe('2026-03-29T00:30:00.000Z');
      expect(() => Instant.fromLocal(d('2026-03-29'), t('01:30'), lisbon, 'reject')).toThrow(HuvelaError);
    });

    it('resolves a repeated wall-clock time', () => {
      expect(Instant.fromLocal(d('2026-10-25'), t('01:30'), lisbon)).toBe('2026-10-25T00:30:00.000Z');
      expect(Instant.fromLocal(d('2026-10-25'), t('01:30'), lisbon, 'later')).toBe('2026-10-25T01:30:00.000Z');
      expect(() => Instant.fromLocal(d('2026-10-25'), t('01:30'), lisbon, 'reject')).toThrow(HuvelaError);
    });

    it('starts a day at the first instant that exists when midnight is skipped', () => {
      // Brazil's last daylight-saving change skipped midnight on 2018-11-04.
      expect(Instant.startOfDay(d('2018-11-04'), saoPaulo)).toBe('2018-11-04T03:00:00.000Z');
      expect(Instant.inZone(i('2018-11-04T03:00:00Z'), saoPaulo).time).toBe('01:00:00');
    });

    it('converts an unambiguous wall-clock time both ways', () => {
      const punch = Instant.fromLocal(d('2026-11-14'), t('22:00'), manaus);
      expect(punch).toBe('2026-11-15T02:00:00.000Z');
      expect(Instant.inZone(punch, manaus)).toEqual({ date: '2026-11-14', time: '22:00:00', offsetSeconds: -14_400 });
    });
  });
});

describe('TimeZone', () => {
  it('accepts IANA names and refuses offsets and unknown zones', () => {
    expect(TimeZone.parse('America/Argentina/Buenos_Aires')).toBe('America/Argentina/Buenos_Aires');
    expect(TimeZone.parse('UTC')).toBe('UTC');
    for (const text of ['+03:00', 'Mars/Olympus_Mons', 'sao paulo', '']) expect(() => TimeZone.parse(text), text).toThrow(HuvelaError);
  });
});

describe('the clock', () => {
  it('needs a zone to say what day it is', () => {
    const clock = fixedClock(i('2026-11-15T02:30:00Z'));
    expect(today(clock, saoPaulo)).toBe('2026-11-14');
    expect(today(clock, lisbon)).toBe('2026-11-15');
  });

  it('can be moved by a test', () => {
    const clock = manualClock(i('2026-11-14T12:00:00Z'));
    clock.advance(Duration.hours(13));
    expect(clock.now()).toBe('2026-11-15T01:00:00.000Z');
    clock.set(i('2027-01-01T00:00:00Z'));
    expect(today(clock, TimeZone.utc)).toBe('2027-01-01');
  });
});
