import { describe, expect, it } from 'vitest';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../time';
import { type SourcedInterval, type WeeklyWindow, decideWindow, intervalsOn, orderedWindow, refuseWeeklyWindow } from './contact-window';

const at = (text: string) => Instant.parse(text);
const time = (text: string) => LocalTime.parse(text);
const saoPaulo = TimeZone.parse('America/Sao_Paulo');
const weekdays: WeeklyWindow = ([1, 2, 3, 4, 5] as const).map(day => ({ day, from: time('08:00:00'), to: time('18:00:00') }));

const interval = (from: string, to: string, source: SourcedInterval['source']): SourcedInterval => ({ from: at(from), to: at(to), source });

describe('a weekly window', () => {
  it('gives its spans of the date\'s day of the week, in the zone', () => {
    // 2026-11-16 is a Monday; São Paulo is three hours behind UTC.
    expect(intervalsOn(weekdays, LocalDate.parse('2026-11-16'), saoPaulo)).toEqual([{ from: at('2026-11-16T11:00:00Z'), to: at('2026-11-16T21:00:00Z') }]);
    expect(intervalsOn(weekdays, LocalDate.parse('2026-11-15'), saoPaulo)).toEqual([]);
  });

  it('refuses no span, too many, and a span that does not end after it starts', () => {
    expect(refuseWeeklyWindow([])).toBe('window_empty');
    expect(refuseWeeklyWindow(Array.from({ length: 22 }, () => weekdays[0]!))).toBe('window_too_long');
    expect(refuseWeeklyWindow([{ day: 1, from: time('18:00:00'), to: time('08:00:00') }])).toBe('window_span');
    expect(refuseWeeklyWindow(weekdays)).toBeNull();
  });

  it('is kept in day and time order', () => {
    expect(orderedWindow([{ day: 2, from: time('08:00:00'), to: time('12:00:00') }, { day: 1, from: time('14:00:00'), to: time('18:00:00') }, { day: 1, from: time('08:00:00'), to: time('12:00:00') }]).map(span => `${span.day} ${span.from}`))
      .toEqual(['1 08:00:00', '1 14:00:00', '2 08:00:00']);
  });
});

describe('the decision', () => {
  const none = { withheld: false, consulted: [] };

  it('is open inside an interval of the union, the most specific source first', () => {
    const intervals = [interval('2026-11-16T11:00:00Z', '2026-11-16T21:00:00Z', 'pack_default'), interval('2026-11-16T09:00:00Z', '2026-11-16T15:00:00Z', 'work_schedule')];
    expect(decideWindow(at('2026-11-16T12:00:00Z'), intervals, none)).toEqual({ open: true, nextOpensAt: null, source: 'work_schedule' });
    expect(decideWindow(at('2026-11-16T20:00:00Z'), intervals, none)).toEqual({ open: true, nextOpensAt: null, source: 'pack_default' });
  });

  it('is closed outside, with the earliest opening; the end of an interval is outside it', () => {
    const intervals = [interval('2026-11-17T11:00:00Z', '2026-11-17T21:00:00Z', 'pack_default'), interval('2026-11-17T10:00:00Z', '2026-11-17T14:00:00Z', 'establishment')];
    expect(decideWindow(at('2026-11-16T21:00:00Z'), intervals, none)).toEqual({ open: false, nextOpensAt: at('2026-11-17T10:00:00Z'), source: 'establishment' });
  });

  it('is closed with no opening when an Establishment has no single window, or nothing opens within the horizon', () => {
    expect(decideWindow(at('2026-11-16T12:00:00Z'), [], { withheld: true, consulted: [] })).toEqual({ open: false, nextOpensAt: null, source: 'no_single_window' });
    expect(decideWindow(at('2026-11-16T12:00:00Z'), [], { withheld: false, consulted: ['pack_default', 'work_schedule'] })).toEqual({ open: false, nextOpensAt: null, source: 'work_schedule' });
  });

  it('is open with nothing to respect when no working time was consulted', () => {
    expect(decideWindow(at('2026-11-16T12:00:00Z'), [], none)).toEqual({ open: true, nextOpensAt: null, source: 'none' });
  });
});
