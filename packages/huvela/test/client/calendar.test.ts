/**
 * The pure part of the calendar screens: rule copy, coverage notices, holiday rows and the add-day
 * form's route input.
 */
import { describe, expect, it } from 'vitest';
import { coverageNotices, dayFormInput, holidayRows, ruleCopy, weekdayOf } from '../../app/kernel/calendar/types';

describe('calendar screens', () => {
  it('maps each rule kind to its sentence and parameters', () => {
    expect(ruleCopy({ kind: 'relative', amount: 1, unit: 'business_days', direction: 'after', dayKind: 'labour' }))
      .toEqual({ key: 'huvela.calendar.explanation.rules.relative_business_days_after', params: { amount: 1, dayKind: 'labour' } });
    expect(ruleCopy({ kind: 'day_of_month', day: 20, months: 1, dayKind: 'banking', shift: 'earlier' }).key).toBe('huvela.calendar.explanation.rules.day_of_month_earlier');
    expect(ruleCopy({ kind: 'earliest_of', rules: [{ kind: 'last_business_day', months: 0, dayKind: 'banking' }] })).toEqual({ key: 'huvela.calendar.explanation.rules.earliest_of', params: { count: 1 } });
  });

  it('tells about unknown levels and levels known only from the Organization, never the others', () => {
    expect(coverageNotices({ national: 'pack', subdivision: 'organization', municipal: 'unknown' }))
      .toEqual([{ level: 'subdivision', status: 'organization' }, { level: 'municipal', status: 'unknown' }]);
    expect(coverageNotices({ national: 'pack', subdivision: 'not_applicable', municipal: 'not_applicable' })).toEqual([]);
  });

  it('sorts holidays by date with their weekday, on the UTC scale', () => {
    const holiday = { scope: 'national' as const, origin: 'pack' as const, name: { key: 'k' }, source: null, unconfirmed: null, day: null };
    expect(holidayRows([{ ...holiday, date: '2026-11-20' }, { ...holiday, date: '2026-04-21' }]).map(row => [row.date, row.weekday]))
      .toEqual([['2026-04-21', 2], ['2026-11-20', 5]]);
    expect(weekdayOf('2026-11-15')).toBe(7);
  });

  it('puts a day on the Establishment when one is chosen, else on the Legal Entity', () => {
    const state = { date: '2026-01-25', kind: 'public_holiday' as const, label: ' Aniversário ', source: '' };
    expect(dayFormInput(state, { legalEntityId: 'le', establishmentId: 'est' })).toEqual({
      legalEntityId: null, establishmentId: 'est', date: '2026-01-25', kind: 'public_holiday', label: 'Aniversário', source: null,
    });
    expect(dayFormInput(state, { legalEntityId: 'le', establishmentId: null })).toMatchObject({ legalEntityId: 'le', establishmentId: null });
  });
});
