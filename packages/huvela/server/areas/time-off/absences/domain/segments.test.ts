import { describe, expect, it } from 'vitest';
import { HuvelaError } from '../../../../kernel/errors';
import type { Id } from '../../../../kernel/ids';
import { LocalDate, LocalTime } from '../../../../kernel/time';
import { type CurrentSegment, type Stretch, checkStretch, collides, countDays, hoursOf, intervalOf, projectRuns, union, valueOn } from './segments';

const d = (text: string) => LocalDate.parse(text);
const time = (text: string) => LocalTime.parse(text);

const whole = (from: string, to: string | null): Stretch => ({ startsOn: d(from), endsOn: to === null ? null : d(to), dayPart: 'full', startTime: null, endTime: null });
const half = (on: string, part: 'first_half' | 'second_half'): Stretch => ({ startsOn: d(on), endsOn: d(on), dayPart: part, startTime: null, endTime: null });
const interval = (on: string, from: string, to: string): Stretch => ({ startsOn: d(on), endsOn: d(on), dayPart: 'interval', startTime: time(from), endTime: time(to) });

const segment = (id: string, stretch: Stretch, absenceId = `absence-${id}`): CurrentSegment => ({ id: id as Id, absenceId: absenceId as Id, ...stretch });

function refusal(act: () => unknown): string | null {
  try {
    act();
    return null;
  }
  catch (error) {
    return error instanceof HuvelaError ? (error.details as { rule: string }).rule : String(error);
  }
}

describe('collides', () => {
  it('refuses two whole days on a shared date, and an open end against anything after it', () => {
    expect(collides(whole('2026-11-10', '2026-11-20'), whole('2026-11-20', '2026-11-25'))).toBe(true);
    expect(collides(whole('2026-11-10', '2026-11-19'), whole('2026-11-20', '2026-11-25'))).toBe(false);
    expect(collides(whole('2027-03-01', '2027-03-02'), whole('2026-11-20', null))).toBe(true);
  });

  it('lets the two halves of a day, or intervals that do not meet, coexist', () => {
    expect(collides(half('2026-11-10', 'first_half'), half('2026-11-10', 'second_half'))).toBe(false);
    expect(collides(half('2026-11-10', 'first_half'), half('2026-11-10', 'first_half'))).toBe(true);
    expect(collides(interval('2026-11-10', '09:00', '11:00'), interval('2026-11-10', '11:00', '12:00'))).toBe(false);
    expect(collides(interval('2026-11-10', '09:00', '11:30'), interval('2026-11-10', '11:00', '12:00'))).toBe(true);
    expect(collides(interval('2026-11-10', '14:00', '15:00'), whole('2026-11-10', '2026-11-10'))).toBe(true);
  });
});

describe('checkStretch', () => {
  const allowed = { openEndAllowed: true, partialAllowed: true };

  it('names the rule a wrong shape breaks', () => {
    expect(refusal(() => checkStretch(whole('2026-11-10', '2026-11-09'), allowed))).toBe('end_before_start');
    expect(refusal(() => checkStretch(whole('2026-11-10', null), { ...allowed, openEndAllowed: false }))).toBe('end_required');
    expect(refusal(() => checkStretch(half('2026-11-10', 'first_half'), { ...allowed, partialAllowed: false }))).toBe('partial_not_allowed');
    expect(refusal(() => checkStretch({ ...half('2026-11-10', 'first_half'), endsOn: d('2026-11-11') }, allowed))).toBe('partial_one_day');
    expect(refusal(() => checkStretch({ ...interval('2026-11-10', '09:00', '10:00'), endTime: null }, allowed))).toBe('interval_required');
    expect(refusal(() => checkStretch(interval('2026-11-10', '10:00', '09:00'), allowed))).toBe('interval_backwards');
  });

  it('accepts a whole stretch, an open end where allowed and a partial day', () => {
    expect(refusal(() => checkStretch(whole('2026-11-10', '2026-11-10'), allowed))).toBeNull();
    expect(refusal(() => checkStretch(whole('2026-11-10', null), allowed))).toBeNull();
    expect(refusal(() => checkStretch(interval('2026-11-10', '09:00', '10:30'), allowed))).toBeNull();
  });
});

describe('projectRuns', () => {
  it('says present, away and present again around a whole-day segment', () => {
    const segments = [segment('s1', whole('2026-11-10', '2026-11-12'))];
    expect(projectRuns(segments, { from: d('2026-11-01'), to: d('2026-11-20') })).toEqual([
      { from: '2026-11-01', to: '2026-11-10', value: { state: 'present' } },
      { from: '2026-11-10', to: '2026-11-13', value: { state: 'away', absenceId: 'absence-s1', segmentId: 's1' } },
      { from: '2026-11-13', to: '2026-11-20', value: { state: 'present' } },
    ]);
  });

  it('keeps consecutive segments of one absence apart, and runs on after an open end', () => {
    const segments = [segment('a', whole('2026-11-01', '2026-11-15'), 'sick'), segment('b', whole('2026-11-16', null), 'sick')];
    expect(projectRuns(segments, { from: d('2026-11-01'), to: null })).toEqual([
      { from: '2026-11-01', to: '2026-11-16', value: { state: 'away', absenceId: 'sick', segmentId: 'a' } },
      { from: '2026-11-16', to: null, value: { state: 'away', absenceId: 'sick', segmentId: 'b' } },
    ]);
  });

  it('gives a partial day a run of its own, and a whole day wins over a partial one', () => {
    const segments = [segment('p', half('2026-11-10', 'first_half')), segment('w', whole('2026-11-12', '2026-11-12'))];
    expect(projectRuns(segments, { from: d('2026-11-10'), to: d('2026-11-13') })).toEqual([
      { from: '2026-11-10', to: '2026-11-11', value: { state: 'partly_away', absenceId: 'absence-p', segmentId: 'p' } },
      { from: '2026-11-11', to: '2026-11-12', value: { state: 'present' } },
      { from: '2026-11-12', to: '2026-11-13', value: { state: 'away', absenceId: 'absence-w', segmentId: 'w' } },
    ]);
    expect(valueOn([segment('p', half('2026-11-12', 'first_half')), segment('w', whole('2026-11-12', '2026-11-12'))], d('2026-11-12'))).toMatchObject({ state: 'away', segmentId: 'w' });
  });
});

describe('quantities', () => {
  it('counts the days a calendar says are working, and skips the others', () => {
    const weekdays = (date: LocalDate) => LocalDate.dayOfWeek(date) <= 5;
    // 2026-11-09 is a Monday: two weeks less the weekend.
    expect(countDays(whole('2026-11-09', '2026-11-22'), weekdays)).toEqual({ counted: 10, skipped: 4 });
    expect(countDays(whole('2026-11-09', '2026-11-22'), () => true)).toEqual({ counted: 14, skipped: 0 });
    expect(countDays(whole('2026-11-09', null), () => true)).toEqual({ counted: 0, skipped: 0 });
  });

  it('counts the hours of an interval exactly', () => {
    expect(hoursOf(interval('2026-11-10', '09:00', '11:00'))).toBe('2');
    expect(hoursOf(interval('2026-11-10', '09:00', '10:30'))).toBe('1.5');
    expect(hoursOf(interval('2026-11-10', '09:00', '09:20'))).toBe('0.33');
  });
});

describe('intervals', () => {
  it('turns a stretch into dates with the end excluded, and joins two', () => {
    expect(intervalOf(whole('2026-11-10', '2026-11-12'))).toEqual({ from: '2026-11-10', to: '2026-11-13' });
    expect(intervalOf(whole('2026-11-10', null))).toEqual({ from: '2026-11-10', to: null });
    expect(union({ from: d('2026-11-10'), to: d('2026-11-13') }, { from: d('2026-11-05'), to: d('2026-11-11') })).toEqual({ from: '2026-11-05', to: '2026-11-13' });
    expect(union({ from: d('2026-11-10'), to: d('2026-11-13') }, { from: d('2026-11-12'), to: null })).toEqual({ from: '2026-11-10', to: null });
  });
});
