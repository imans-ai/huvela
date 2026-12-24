import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../../kernel/time';
import { type BlackoutRule, effectOf, firstSharedDay, overlapOf } from './rules';

const day = (text: string) => LocalDate.parse(text);

const rule = (over: Partial<BlackoutRule> = {}): BlackoutRule => ({
  startsOn: day('2026-12-15'),
  endsOn: day('2026-12-31'),
  effect: 'block',
  categories: [],
  typeCodes: [],
  exceptions: [],
  ...over,
});

const absence = (over: Partial<{ relationshipId: string; category: string; typeCode: string; periods: { startsOn: LocalDate; endsOn: LocalDate }[] }> = {}) => ({
  relationshipId: 'rel-1',
  category: 'vacation',
  typeCode: 'br.vacation',
  periods: [{ startsOn: day('2026-12-28'), endsOn: day('2027-01-08') }],
  ...over,
});

describe('which absences a Blackout Period is about', () => {
  it('applies to any type when it names none, on the first overlapping period', () => {
    expect(overlapOf(rule(), absence())).toEqual({ startsOn: day('2026-12-28'), endsOn: day('2027-01-08') });
  });

  it('does not apply outside its dates, to an exception, or to a category or type it does not name', () => {
    expect(overlapOf(rule(), absence({ periods: [{ startsOn: day('2027-01-02'), endsOn: day('2027-01-08') }] }))).toBeNull();
    expect(overlapOf(rule({ exceptions: ['rel-1'] }), absence())).toBeNull();
    expect(overlapOf(rule({ categories: ['other'] }), absence())).toBeNull();
    expect(overlapOf(rule({ typeCodes: ['br.vacation'] }), absence({ category: 'other' }))).not.toBeNull();
  });

  it('touches only its own edge days: a period ending on its first day overlaps', () => {
    expect(overlapOf(rule(), absence({ periods: [{ startsOn: day('2026-12-10'), endsOn: day('2026-12-15') }] }))).not.toBeNull();
    expect(overlapOf(rule(), absence({ periods: [{ startsOn: day('2026-12-10'), endsOn: day('2026-12-14') }] }))).toBeNull();
  });

  it('reads its scope on the first day both hold', () => {
    expect(firstSharedDay(rule(), { startsOn: day('2026-12-10'), endsOn: day('2026-12-20') })).toBe('2026-12-15');
    expect(firstSharedDay(rule(), { startsOn: day('2026-12-20'), endsOn: day('2026-12-22') })).toBe('2026-12-20');
  });
});

describe('what a Blackout Period does', () => {
  it('blocks a worker request and warns of one that only warns', () => {
    expect(effectOf({ origin: 'request', protected: false, effects: ['warn', 'block'] })).toBe('block');
    expect(effectOf({ origin: 'request', protected: false, effects: ['warn'] })).toBe('warn');
  });

  it('only warns employer programming, even under a block', () => {
    expect(effectOf({ origin: 'programming', protected: false, effects: ['block'] })).toBe('warn');
  });

  it('never touches a protected type, HR recording, or nothing at all', () => {
    expect(effectOf({ origin: 'request', protected: true, effects: ['block'] })).toBe('none');
    expect(effectOf({ origin: 'recording', protected: false, effects: ['block'] })).toBe('none');
    expect(effectOf({ origin: 'request', protected: false, effects: [] })).toBe('none');
  });
});
