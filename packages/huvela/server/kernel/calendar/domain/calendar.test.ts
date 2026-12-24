import { describe, expect, it } from 'vitest';
import type { DatasetResult } from '../../country';
import { LocalDate } from '../../time';
import type { DayKindsContent, HolidaysContent } from '../ports';
import {
  type CalendarReader, type CalendarYear, type DeadlineRule, YearNotLoaded, addBusinessDays, coverageWarnings, deadline, evaluate,
  organizationDaysIn, pinsOf,
} from './calendar';
import { type OrganizationDay, assembleYear } from './year';

const day = (text: string) => LocalDate.parse(text);

/** A fictional country: labour days are Monday to Saturday, banking days Monday to Friday. */
const DAY_KINDS: DayKindsContent = {
  labour: { restDays: [7], closedBy: ['national', 'subdivision', 'municipal', 'employer'], source: 'Fictional labour act, art. 1' },
  banking: { restDays: [6, 7], closedBy: ['national', 'subdivision', 'municipal'], source: 'Fictional banking act, art. 1' },
};

/** Fictional holidays chosen to fall on weekends, back to back and at month and year ends. */
const HOLIDAYS: HolidaysContent = {
  labelPrefix: 'test.holidays',
  coverage: { national: true, subdivisions: ['NR'], municipalities: [] },
  holidays: [
    { date: '2026-01-01', code: 'new_year', scope: 'national', subdivision: null, source: 'Act 1', unconfirmed: null },
    { date: '2026-04-30', code: 'eve', scope: 'national', subdivision: null, source: 'Act 2', unconfirmed: null },
    { date: '2026-05-01', code: 'labour', scope: 'national', subdivision: null, source: 'Act 3', unconfirmed: null },
    { date: '2026-09-07', code: 'independence', scope: 'national', subdivision: null, source: 'Act 4', unconfirmed: null },
    { date: '2026-09-05', code: 'north', scope: 'subdivision', subdivision: 'NR', source: 'State act 1', unconfirmed: null },
    { date: '2026-09-08', code: 'south', scope: 'subdivision', subdivision: 'SR', source: 'State act 2', unconfirmed: null },
    { date: '2026-12-31', code: 'year_end', scope: 'national', subdivision: null, source: 'Act 5', unconfirmed: null },
    { date: '2027-01-01', code: 'new_year', scope: 'national', subdivision: null, source: 'Act 1', unconfirmed: null },
  ],
};

const pin = (key: string, version: string) => ({ pack: 'test', release: '1.0.0', key, version, hash: `sha256:${'0'.repeat(64)}` });

function found<T>(key: string, content: T): DatasetResult<T> {
  return { status: 'found', content, pin: pin(key, '1'), validFrom: day('2026-01-01'), validTo: null, sources: [{ title: 'Fictional' }] };
}

const stale: DatasetResult<HolidaysContent> = { status: 'stale_dataset', key: 'calendar.holidays', pack: 'test', release: '1.0.0', coverageUntil: day('2027-12-31') };

function holidaysFor(year: number, shipped: boolean): DatasetResult<HolidaysContent> {
  if (year === 2028) return stale;
  if (!shipped) return { status: 'unsupported', key: 'calendar.holidays', pack: 'test', reason: 'no_dataset' };
  return found('calendar.holidays', HOLIDAYS);
}

/** A source over 2025 to 2027 (2028 is past coverage) for a place in the subdivision `NR`. */
function source(options: { organizationDays?: OrganizationDay[]; establishment?: boolean; holidays?: boolean } = {}) {
  const years = new Map<number, CalendarYear>();
  for (const year of [2025, 2026, 2027, 2028]) {
    years.set(year, assembleYear({
      year,
      place: { subdivision: 'NR', municipalityCode: null, establishment: options.establishment ?? true },
      dayKinds: found('calendar.day-kinds', DAY_KINDS),
      holidays: holidaysFor(year, options.holidays !== false),
      organizationDays: options.organizationDays ?? [],
    }));
  }
  return (year: number) => years.get(year);
}

function run<T>(read: (reader: CalendarReader) => T, organizationDays: OrganizationDay[] = []): T {
  const result = evaluate(source({ organizationDays }), read);
  if (result.status !== 'found') throw new Error(`unexpected ${result.status}`);
  return result.value;
}

const at = (rule: DeadlineRule, anchor: string, organizationDays: OrganizationDay[] = []) => run(reader => deadline(reader, rule, day(anchor)), organizationDays);

function refusal(rule: DeadlineRule): unknown {
  try {
    at(rule, '2026-03-02');
  }
  catch (error) {
    return error;
  }
  throw new Error('expected a refusal');
}

describe('business days by day kind', () => {
  it('counts a Saturday as a labour day and not as a banking day', () => {
    const saturday = run(reader => [reader.day(day('2026-03-07'), 'labour'), reader.day(day('2026-03-07'), 'banking')]);
    expect(saturday.map(facts => facts.business)).toEqual([true, false]);
    expect(saturday[1]!.reasons).toEqual([{ kind: 'rest_day', dayOfWeek: 6 }]);
  });

  it('closes a day for the national holidays and those of the place\'s own subdivision only', () => {
    const facts = run(reader => [day('2026-09-05'), day('2026-09-07'), day('2026-09-08')].map(date => reader.day(date, 'labour')));
    expect(facts.map(item => item.business)).toEqual([false, false, true]);
    expect(facts[0]!.reasons[0]).toMatchObject({ kind: 'holiday', holiday: { scope: 'subdivision', name: { key: 'test.holidays.north' }, origin: 'pack' } });
  });

  it('closes a labour day for an employer-observed day but leaves the banking day open, noting the day', () => {
    const observed: OrganizationDay = { id: 'd1', version: 1, date: day('2026-12-24'), kind: 'employer_observed', on: 'legal_entity', label: 'Company day', source: null };
    const [labour, banking] = run(reader => [reader.day(day('2026-12-24'), 'labour'), reader.day(day('2026-12-24'), 'banking')], [observed]);
    expect(labour!.business).toBe(false);
    expect(banking).toMatchObject({ business: true, holidays: [{ scope: 'employer', name: { text: 'Company day' } }] });
  });
});

describe('adding business days', () => {
  it('passes over consecutive holidays and a weekend, not counting the start', () => {
    // Wed 29 Apr + 1 banking day: Thu 30 (holiday), Fri 1 May (holiday), Sat, Sun → Mon 4 May.
    const result = run(reader => addBusinessDays(reader, day('2026-04-29'), 1, 'banking'));
    expect(result.date).toBe('2026-05-04');
    expect(result.skipped.map(facts => facts.date)).toEqual(['2026-04-30', '2026-05-01', '2026-05-02', '2026-05-03']);
  });

  it('goes backwards with a negative count and crosses the year end', () => {
    // Mon 4 Jan 2027 − 2 banking days: Sun 3, Sat 2, Fri 1 (holiday) pass; Thu 31 Dec (holiday) passes; Wed 30, Tue 29.
    expect(run(reader => addBusinessDays(reader, day('2027-01-04'), -2, 'banking')).date).toBe('2026-12-29');
  });

  it('gives the day itself for zero when it is a business day, else the next one', () => {
    expect(run(reader => addBusinessDays(reader, day('2026-03-04'), 0, 'banking')).date).toBe('2026-03-04');
    expect(run(reader => addBusinessDays(reader, day('2026-04-30'), 0, 'banking')).date).toBe('2026-05-04');
  });
});

describe('deadline rules', () => {
  it('relative calendar days, with no shift and shifted to the next business day', () => {
    const plain = at({ kind: 'relative', amount: 10, unit: 'calendar_days', direction: 'after' }, '2026-04-21');
    expect(plain).toMatchObject({ start: '2026-05-01', date: '2026-05-01', skipped: [] });
    const later = at({ kind: 'relative', amount: 10, unit: 'calendar_days', direction: 'after', dayKind: 'banking', shift: 'later' }, '2026-04-21');
    expect(later).toMatchObject({ start: '2026-05-01', date: '2026-05-04' });
    expect(later.skipped.map(facts => facts.date)).toEqual(['2026-05-01', '2026-05-02', '2026-05-03']);
  });

  it('relative calendar days before the anchor, shifted earlier across a month end', () => {
    const result = at({ kind: 'relative', amount: 2, unit: 'calendar_days', direction: 'before', dayKind: 'banking', shift: 'earlier' }, '2026-05-03');
    // Fri 1 May is a holiday, Thu 30 Apr too → Wed 29 Apr.
    expect(result).toMatchObject({ start: '2026-05-01', date: '2026-04-29' });
  });

  it('relative business days after and before', () => {
    expect(at({ kind: 'relative', amount: 1, unit: 'business_days', direction: 'after', dayKind: 'labour' }, '2026-09-04').date).toBe('2026-09-08');
    expect(at({ kind: 'relative', amount: 3, unit: 'business_days', direction: 'before', dayKind: 'banking' }, '2026-05-04').date).toBe('2026-04-27');
  });

  it('day of the month, clamped to the month end and shifted earlier or later', () => {
    // 31 of next month from February: April has 30 days; Thu 30 Apr is a holiday.
    const earlier = at({ kind: 'day_of_month', day: 31, months: 2, dayKind: 'banking', shift: 'earlier' }, '2026-02-10');
    expect(earlier).toMatchObject({ start: '2026-04-30', date: '2026-04-29' });
    const later = at({ kind: 'day_of_month', day: 31, months: 2, dayKind: 'banking', shift: 'later' }, '2026-02-10');
    expect(later.date).toBe('2026-05-04');
    const none = at({ kind: 'day_of_month', day: 31, months: 2, dayKind: 'banking', shift: 'none' }, '2026-02-10');
    expect(none.date).toBe('2026-04-30');
  });

  it('day of the month in the next year', () => {
    // 1 January 2027 is a holiday (Friday), then the weekend → Mon 4 Jan.
    expect(at({ kind: 'day_of_month', day: 1, months: 1, dayKind: 'banking', shift: 'later' }, '2026-12-15').date).toBe('2027-01-04');
  });

  it('last business day of a month ending on a weekend and of a year ending on a holiday', () => {
    // May 2026 ends on Sunday 31 → Fri 29.
    expect(at({ kind: 'last_business_day', months: 1, dayKind: 'banking' }, '2026-04-15')).toMatchObject({ start: '2026-05-31', date: '2026-05-29' });
    // December 2026 ends on Thu 31, a holiday → Wed 30.
    expect(at({ kind: 'last_business_day', months: 0, dayKind: 'banking' }, '2026-12-01').date).toBe('2026-12-30');
  });

  it('earliest of and latest of, keeping every candidate and naming the one chosen', () => {
    const rules: DeadlineRule[] = [
      { kind: 'day_of_month', day: 15, months: 1, dayKind: 'banking', shift: 'earlier' },
      { kind: 'relative', amount: 10, unit: 'calendar_days', direction: 'after' },
    ];
    const earliest = at({ kind: 'earliest_of', rules }, '2026-03-02');
    expect(earliest).toMatchObject({ date: '2026-03-12', chosen: 1 });
    expect(earliest.candidates.map(candidate => candidate.date)).toEqual(['2026-04-15', '2026-03-12']);
    expect(at({ kind: 'latest_of', rules }, '2026-03-02')).toMatchObject({ date: '2026-04-15', chosen: 0 });
  });

  it('refuses a rule that cannot be evaluated', () => {
    expect(refusal({ kind: 'relative', amount: 2, unit: 'business_days', direction: 'after' })).toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.calendar.errors.rule_day_kind' });
    expect(refusal({ kind: 'day_of_month', day: 32, months: 0, dayKind: 'banking', shift: 'none' })).toMatchObject({ i18nKey: 'huvela.calendar.errors.rule_day' });
    expect(refusal({ kind: 'earliest_of', rules: [] })).toMatchObject({ i18nKey: 'huvela.calendar.errors.rule_empty' });
  });

  it('names the Organization days a deadline passed over', () => {
    const own: OrganizationDay = { id: 'municipal-1', version: 1, date: day('2026-03-03'), kind: 'public_holiday', on: 'establishment', label: 'City day', source: 'Municipal law 1' };
    const result = at({ kind: 'relative', amount: 1, unit: 'business_days', direction: 'after', dayKind: 'labour' }, '2026-03-02', [own]);
    expect(result.date).toBe('2026-03-04');
    expect(organizationDaysIn(result)).toEqual(['municipal-1']);
  });
});

describe('years, coverage and staleness', () => {
  it('answers stale_dataset past the datasets\' coverage, with the release and the date', () => {
    const result = evaluate(source(), reader => addBusinessDays(reader, day('2027-12-30'), 3, 'banking'));
    expect(result).toEqual({ status: 'stale_dataset', key: 'calendar.holidays', pack: 'test', release: '1.0.0', coverageUntil: '2027-12-31' });
  });

  it('asks the caller to load a year it does not have', () => {
    expect(() => evaluate(() => undefined, reader => reader.day(day('2026-01-02'), 'labour'))).toThrow(YearNotLoaded);
  });

  it('reports the dataset versions used and the levels whose holidays are unknown', () => {
    const result = evaluate(source(), reader => addBusinessDays(reader, day('2026-12-30'), 2, 'banking'));
    if (result.status !== 'found') throw new Error('expected found');
    expect(result.years.map(year => year.year)).toEqual([2026, 2027]);
    expect(pinsOf(result.years).map(item => item.key)).toEqual(['calendar.day-kinds', 'calendar.holidays']);
    expect(coverageWarnings(result.years)).toEqual([{ year: 2026, level: 'municipal' }, { year: 2027, level: 'municipal' }]);
  });

  it('takes the Organization\'s public holidays as the only ones known where the pack ships none', () => {
    const lisbonDay: OrganizationDay = { id: 'x', version: 1, date: day('2026-06-13'), kind: 'public_holiday', on: 'establishment', label: 'Santo António', source: 'Municipal' };
    const year = source({ holidays: false, organizationDays: [lisbonDay] })(2026);
    expect(year).toMatchObject({ status: 'known', coverage: { national: 'organization', subdivision: 'organization', municipal: 'organization' } });
    const empty = source({ holidays: false })(2026);
    expect(empty).toMatchObject({ coverage: { national: 'unknown', subdivision: 'unknown', municipal: 'unknown' } });
  });

  it('gives a Legal Entity\'s calendar only the Legal Entity\'s own days, with no municipal level', () => {
    const onEstablishment: OrganizationDay = { id: 'e', version: 1, date: day('2026-03-03'), kind: 'public_holiday', on: 'establishment', label: 'City', source: null };
    const year = assembleYear({
      year: 2026,
      place: { subdivision: null, municipalityCode: null, establishment: false },
      dayKinds: found('calendar.day-kinds', DAY_KINDS),
      holidays: found('calendar.holidays', HOLIDAYS),
      organizationDays: [onEstablishment],
    });
    expect(year).toMatchObject({ status: 'known', coverage: { national: 'pack', subdivision: 'not_applicable', municipal: 'not_applicable' } });
    if (year.status !== 'known') return;
    expect(year.holidays.every(holiday => holiday.scope === 'national')).toBe(true);
  });
});
