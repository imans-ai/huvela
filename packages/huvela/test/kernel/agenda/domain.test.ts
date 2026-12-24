/**
 * The pure rules of the DP calendar (ADR 0033): the timing of an item, the bounded window, the
 * periods of a recurring obligation, which source answers a family, holders and the order of the
 * list.
 */
import { describe, expect, it } from 'vitest';
import {
  DUE_SOON_DAYS, answering, holderProblem, holderToken, listOrder, occurrenceKey, periodsFor, recurrenceOf, scheduleProblem, timingOf, weekOf, windowProblem,
} from '../../../server/kernel/agenda/domain/agenda';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';

const d = (text: string) => LocalDate.parse(text);

describe('the timing of an item', () => {
  const open = { kind: 'deadline', completion: 'open' } as const;

  it('is due soon within seven days, including the day itself, and upcoming before that', () => {
    expect(DUE_SOON_DAYS).toBe(7);
    expect(timingOf({ ...open, due: d('2026-11-30') }, d('2026-11-23'))).toBe('due_soon');
    expect(timingOf({ ...open, due: d('2026-11-23') }, d('2026-11-23'))).toBe('due_soon');
    expect(timingOf({ ...open, due: d('2026-12-01') }, d('2026-11-23'))).toBe('upcoming');
  });

  it('is overdue from the day after, while it can still be done', () => {
    expect(timingOf({ ...open, due: d('2026-11-22') }, d('2026-11-23'))).toBe('overdue');
    expect(timingOf({ ...open, due: d('2026-11-10'), window: { to: d('2026-11-25') } }, d('2026-11-23'))).toBe('overdue');
    expect(timingOf({ ...open, due: d('2026-11-10'), window: { to: d('2026-11-23') } }, d('2026-11-23'))).toBe('overdue');
  });

  it('is missed once its window has ended, and for an event or a milestone once its day has passed', () => {
    expect(timingOf({ ...open, due: d('2026-11-10'), window: { to: d('2026-11-22') } }, d('2026-11-23'))).toBe('missed');
    expect(timingOf({ kind: 'recurring_event', completion: 'open', due: d('2026-11-22') }, d('2026-11-23'))).toBe('missed');
    expect(timingOf({ kind: 'milestone', completion: 'open', due: d('2026-11-22') }, d('2026-11-23'))).toBe('missed');
    expect(timingOf({ kind: 'milestone', completion: 'open', due: d('2026-11-23') }, d('2026-11-23'))).toBe('due_soon');
  });

  it('is closed whatever the date once done, waived or not applicable', () => {
    for (const completion of ['done', 'waived', 'not_applicable'] as const) {
      expect(timingOf({ kind: 'deadline', completion, due: d('2020-01-01') }, d('2026-11-23'))).toBe('closed');
    }
  });
});

describe('the window of a read', () => {
  it('is at most thirteen months and never reversed', () => {
    expect(windowProblem(d('2026-01-01'), d('2027-02-01'))).toBeNull();
    expect(windowProblem(d('2026-01-01'), d('2027-02-02'))).toBe('window_too_long');
    expect(windowProblem(d('2026-02-02'), d('2026-02-01'))).toBe('window_reversed');
    expect(windowProblem(d('2026-02-01'), d('2026-02-01'))).toBeNull();
  });
});

describe('the list order and the week', () => {
  it('puts overdue and missed first, then orders by due day and key', () => {
    const rows = [
      { timing: 'upcoming', due: d('2026-12-01'), key: 'b' },
      { timing: 'due_soon', due: d('2026-11-25'), key: 'a' },
      { timing: 'overdue', due: d('2026-11-20'), key: 'z' },
      { timing: 'missed', due: d('2026-11-10'), key: 'y' },
      { timing: 'due_soon', due: d('2026-11-25'), key: 'A' },
    ] as const;
    expect([...rows].sort(listOrder).map(row => row.key)).toEqual(['y', 'z', 'A', 'a', 'b']);
  });

  it('groups a day under the Monday of its week', () => {
    expect(weekOf(d('2026-11-23'))).toBe(d('2026-11-23'));
    expect(weekOf(d('2026-11-29'))).toBe(d('2026-11-23'));
    expect(weekOf(d('2026-11-30'))).toBe(d('2026-11-30'));
  });
});

describe('recurring rules', () => {
  it('lists every month from `reach` months before the window, labelled by month', () => {
    const periods = periodsFor({ every: 'month' }, d('2026-03-10'), d('2026-04-02'), 2);
    expect(periods.map(period => period.label)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
    expect(periods[1]).toMatchObject({ start: d('2026-02-01'), end: d('2026-02-28') });
  });

  it('lists the yearly periods the window may reach, each in its month', () => {
    const periods = periodsFor({ every: 'year', month: 2 }, d('2026-06-01'), d('2027-01-31'), 12);
    expect(periods.map(period => period.label)).toEqual(['2025', '2026', '2027']);
    expect(periods[1]).toMatchObject({ start: d('2026-02-01'), end: d('2026-02-28') });
  });

  it('names an occurrence by its code and period, never by its date', () => {
    expect(occurrenceKey('br.fgts_monthly', '2026-10')).toBe('br.fgts_monthly:2026-10');
  });

  it('reads the recurrence of a schedule and refuses a month out of range', () => {
    const rule = { kind: 'last_business_day', months: 0, dayKind: 'banking' } as const;
    expect(recurrenceOf({ kind: 'once', date: d('2026-11-23') })).toBeNull();
    expect(recurrenceOf({ kind: 'monthly', rule })).toEqual({ every: 'month' });
    expect(recurrenceOf({ kind: 'yearly', month: 3, rule })).toEqual({ every: 'year', month: 3 });
    expect(scheduleProblem({ kind: 'yearly', month: 13, rule })).toBe('month_out_of_range');
    expect(scheduleProblem({ kind: 'yearly', month: 12, rule })).toBeNull();
    expect(scheduleProblem({ kind: 'monthly', rule })).toBeNull();
  });
});

describe('which source answers a family', () => {
  const pack = { code: 'br.statutory_calendar', families: ['fgts', 'taxes'], authoritative: false };
  const obligations = { code: 'obligations.filings', families: ['fgts'], authoritative: true };

  it('lets an authoritative source replace a non-authoritative one for the same family, whatever the order', () => {
    for (const order of [[pack, obligations], [obligations, pack]]) {
      const result = answering(order);
      expect(result.byFamily.get('fgts')).toBe('obligations.filings');
      expect(result.byFamily.get('taxes')).toBe('br.statutory_calendar');
      expect(result.superseded).toEqual([{ family: 'fgts', code: 'br.statutory_calendar', by: 'obligations.filings' }]);
    }
  });

  it('refuses two sources of the same standing for one family', () => {
    expect(() => answering([pack, { ...pack, code: 'generic.calendar' }])).toThrow(/answered by both/);
  });
});

describe('responsibility holders', () => {
  const personId = '00000000-0000-4000-8000-000000000001' as Id;

  it('refuses a profile or an external party without a name', () => {
    expect(holderProblem({ kind: 'profile', profile: ' ' })).toBe('profile_required');
    expect(holderProblem({ kind: 'external', name: '' })).toBe('external_name_required');
    expect(holderProblem({ kind: 'person', personId })).toBeNull();
    expect(holderProblem({ kind: 'nobody' })).toBeNull();
  });

  it('names the token of the responsible filter, nobody and an empty cell alike', () => {
    expect(holderToken(null)).toBe('unassigned');
    expect(holderToken({ kind: 'nobody' })).toBe('unassigned');
    expect(holderToken({ kind: 'external', name: 'Contabilidade' })).toBe('external');
    expect(holderToken({ kind: 'profile', profile: 'payroll_analyst' })).toBe('profile:payroll_analyst');
    expect(holderToken({ kind: 'person', personId })).toBe(`person:${personId}`);
  });
});
