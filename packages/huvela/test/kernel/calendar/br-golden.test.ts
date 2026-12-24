/**
 * Golden cases of the `br` pack's calendar: deadlines that depend on Brazilian holidays, each
 * citing the rule's source and the dataset version it used. Pure: the pack's dataset files and the
 * calendar's domain, no database. Not legal advice.
 */
import { describe, expect, it } from 'vitest';
import { type DayKindsContent, type HolidaysContent, DAY_KINDS_DATASET, HOLIDAYS_DATASET } from '../../../server/kernel/calendar/ports';
import { type DeadlineRule, deadline, evaluate, pinsOf } from '../../../server/kernel/calendar/domain/calendar';
import { type CalendarPlace, assembleYear } from '../../../server/kernel/calendar/domain/year';
import { readDataset } from '../../../server/kernel/country/ports';
import { LocalDate } from '../../../server/kernel/time';
import { brDayKinds, brHolidays } from '../../../server/packs/br/calendar';

const SAO_PAULO: CalendarPlace = { subdivision: 'SP', municipalityCode: null, establishment: true };
const MANAUS: CalendarPlace = { subdivision: 'AM', municipalityCode: null, establishment: true };
const CURITIBA: CalendarPlace = { subdivision: 'PR', municipalityCode: null, establishment: true };

function evaluateAt(place: CalendarPlace, rule: DeadlineRule, anchor: string) {
  const source = (year: number) => {
    const on = LocalDate.of(year, 1, 1);
    return assembleYear({
      year,
      place,
      dayKinds: readDataset<DayKindsContent>(brDayKinds, on),
      holidays: readDataset<HolidaysContent>(brHolidays, on),
      organizationDays: [],
    });
  };
  const result = evaluate(source, reader => deadline(reader, rule, LocalDate.parse(anchor)));
  if (result.status !== 'found') throw new Error(`unexpected ${result.status}`);
  return { date: result.value.date, skipped: result.value.skipped.map(day => day.date), versions: pinsOf(result.years).map(pin => `${pin.key} ${pin.version}`) };
}

/** The first business day after an event, for the labour kind. */
const firstLabourDayAfter: DeadlineRule = { kind: 'relative', amount: 1, unit: 'business_days', direction: 'after', dayKind: 'labour' };

describe('br calendar golden cases', () => {
  it('FGTS of October 2026 is due on Thursday 19 November: the 20th is Consciência Negra', () => {
    // Source: FGTS monthly due day, the 20th of the following month, brought forward when it is not
    // a business day (`fgts_monthly_due_day`, FGTS Digital).
    // Holiday: Lei 14.759/2023. Dataset: calendar.holidays 2026.1.
    const result = evaluateAt(SAO_PAULO, { kind: 'day_of_month', day: 20, months: 1, dayKind: 'banking', shift: 'earlier' }, '2026-10-31');
    expect(result).toEqual({ date: '2026-11-19', skipped: ['2026-11-20'], versions: [`${DAY_KINDS_DATASET} 2026.1`, `${HOLIDAYS_DATASET} 2026.1`] });
  });

  it('a CAT for an accident on Monday 20 April 2026 is due on Wednesday 22: the 21st is Tiradentes', () => {
    // Source: CAT by the first business day after the accident (Lei 8.213/1991, art. 22;
    // `cat.deadline`). Holiday: Lei 662/1949.
    // Dataset: calendar.holidays 2026.1.
    expect(evaluateAt(SAO_PAULO, firstLabourDayAfter, '2026-04-20')).toMatchObject({ date: '2026-04-22', skipped: ['2026-04-21'] });
  });

  it('the same CAT rule gives a different day in São Paulo and in Curitiba on 8 July 2026', () => {
    // Source: as above. Holiday: 9 July, Lei estadual SP 9.497/1997; Paraná has no state holiday
    // (Lei estadual PR 18.384/2014). Dataset: calendar.holidays 2026.1.
    expect(evaluateAt(SAO_PAULO, firstLabourDayAfter, '2026-07-08')).toMatchObject({ date: '2026-07-10', skipped: ['2026-07-09'] });
    expect(evaluateAt(CURITIBA, firstLabourDayAfter, '2026-07-08')).toMatchObject({ date: '2026-07-09', skipped: [] });
  });

  it('in Manaus a state holiday on Saturday, Sunday and Independence Day run together', () => {
    // Source: as above. Holidays: 5 September, Lei Promulgada AM 25/1977 (marked unconfirmed in the
    // dataset); 7 September, Lei 662/1949. Saturday is a labour business day in São Paulo.
    // Dataset: calendar.holidays 2026.1.
    expect(evaluateAt(MANAUS, firstLabourDayAfter, '2026-09-04')).toMatchObject({ date: '2026-09-08', skipped: ['2026-09-05', '2026-09-06', '2026-09-07'] });
    expect(evaluateAt(SAO_PAULO, firstLabourDayAfter, '2026-09-04')).toMatchObject({ date: '2026-09-05' });
  });

  it('the payroll events of October 2027 are due on Friday 12 November: the 15th is Proclamação da República', () => {
    // Source: eSocial periodic events by the 15th of the following month
    // (S-1200/S-1210), brought forward when there is
    // no banking business, as the FGTS rule. Holiday: Lei 662/1949. Dataset: calendar.holidays 2027.1.
    expect(evaluateAt(SAO_PAULO, { kind: 'day_of_month', day: 15, months: 1, dayKind: 'banking', shift: 'earlier' }, '2027-10-01'))
      .toMatchObject({ date: '2027-11-12', skipped: ['2027-11-15', '2027-11-14', '2027-11-13'], versions: [`${DAY_KINDS_DATASET} 2026.1`, `${HOLIDAYS_DATASET} 2027.1`] });
  });

  it('the year turn: the first labour day after 31 December 2026 is Saturday 2 January 2027', () => {
    // Holiday: 1 January, Lei 662/1949; Saturday is a labour business day (Lei 605/1949).
    // Datasets: calendar.holidays 2026.1 and 2027.1.
    expect(evaluateAt(SAO_PAULO, firstLabourDayAfter, '2026-12-31')).toMatchObject({
      date: '2027-01-02',
      skipped: ['2027-01-01'],
      versions: [`${DAY_KINDS_DATASET} 2026.1`, `${HOLIDAYS_DATASET} 2027.1`],
    });
  });
});
