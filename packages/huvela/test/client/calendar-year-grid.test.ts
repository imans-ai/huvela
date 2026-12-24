/**
 * The year grid of the Settings page "Calendars": months, weeks and cells from a year, a locale and
 * the year's days; the locale's first weekday; the keyboard's next day; the holiday layers.
 */
import { describe, expect, it } from 'vitest';
import { cellOf, firstWeekday, holidaysOnLayers, moveDay, yearGrid } from '../../app/kernel/calendar/year-grid';
import type { Holiday } from '../../app/kernel/calendar/types';

const holiday = (date: string, scope: Holiday['scope'], origin: Holiday['origin'] = 'pack'): Holiday => ({
  date,
  scope,
  origin,
  name: origin === 'pack' ? { key: `k.${date}` } : { text: `Day ${date}` },
  source: origin === 'pack' ? 'Lei 662/1949' : null,
  unconfirmed: null,
  day: origin === 'organization' ? { id: `id-${date}`, version: 1 } : null,
});

describe('firstWeekday', () => {
  it('follows the locale: Sunday in Brazil and the United States, Monday in Spain and Britain', () => {
    expect(firstWeekday('pt-BR')).toBe(7);
    expect(firstWeekday('en-US')).toBe(7);
    expect(firstWeekday('es-ES')).toBe(1);
    expect(firstWeekday('en-GB')).toBe(1);
  });

  it('falls back to Monday for a tag it cannot read', () => {
    expect(firstWeekday('not a tag')).toBe(1);
  });
});

describe('yearGrid', () => {
  const days = {
    restDays: [7],
    holidays: [
      holiday('2026-01-01', 'national'),
      holiday('2026-07-09', 'subdivision'),
      holiday('2026-12-24', 'employer', 'organization'),
      holiday('2026-01-25', 'municipal', 'organization'),
      holiday('2027-01-01', 'national'),
    ],
  };

  it('lays twelve months in weeks of seven, starting on the locale\'s first weekday', () => {
    const grid = yearGrid(2026, 'pt-BR', days);
    expect(grid.firstWeekday).toBe(7);
    expect(grid.weekdays).toEqual([7, 1, 2, 3, 4, 5, 6]);
    expect(grid.months.map(month => month.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const month of grid.months) {
      for (const week of month.weeks) expect(week.cells).toHaveLength(7);
    }
    // 1 January 2026 is a Thursday: four blanks before it when weeks start on Sunday.
    const january = grid.months[0]!;
    expect(january.key).toBe('2026-01');
    expect(january.weeks[0]!.cells.slice(0, 4)).toEqual([null, null, null, null]);
    expect(january.weeks[0]!.cells[4]).toMatchObject({ date: '2026-01-01', day: 1, weekday: 4 });
    expect(january.weeks).toHaveLength(5);
    const cells = grid.months.flatMap(month => month.weeks.flatMap(week => week.cells)).filter(cell => cell !== null);
    expect(cells).toHaveLength(365);
  });

  it('starts the weeks on Monday for a Monday locale', () => {
    const grid = yearGrid(2026, 'es-ES', days);
    expect(grid.weekdays).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(grid.months[0]!.weeks[0]!.cells.slice(0, 3)).toEqual([null, null, null]);
    // February 2026 starts on a Sunday: six blanks, then four more weeks.
    const february = grid.months[1]!;
    expect(february.weeks[0]!.cells[6]).toMatchObject({ date: '2026-02-01' });
    expect(february.weeks).toHaveLength(5);
  });

  it('gives each day its kind: a public holiday over the employer\'s day off over a rest day', () => {
    const grid = yearGrid(2026, 'pt-BR', {
      ...days,
      holidays: [...days.holidays, holiday('2026-01-01', 'employer', 'organization'), holiday('2026-01-04', 'employer', 'organization')],
    });
    const cell = (date: string) => grid.months.flatMap(month => month.weeks.flatMap(week => week.cells)).find(found => found?.date === date);
    expect(cell('2026-01-01')).toMatchObject({ kind: 'holiday' });
    expect(cell('2026-01-01')!.holidays).toHaveLength(2);
    expect(cell('2026-01-25')).toMatchObject({ kind: 'holiday', weekday: 7 });
    expect(cell('2026-12-24')).toMatchObject({ kind: 'day_off' });
    expect(cell('2026-01-04')).toMatchObject({ kind: 'day_off' });
    expect(cell('2026-01-11')).toMatchObject({ kind: 'rest', holidays: [] });
    expect(cell('2026-01-10')).toMatchObject({ kind: 'working' });
  });

  it('counts 29 February in a leap year and ignores days of other years', () => {
    const grid = yearGrid(2028, 'en-US', days);
    const cells = grid.months.flatMap(month => month.weeks.flatMap(week => week.cells)).filter(cell => cell !== null);
    expect(cells).toHaveLength(366);
    expect(cells.every(cell => cell.holidays.length === 0)).toBe(true);
  });
});

describe('moveDay', () => {
  const at = { year: 2026, firstWeekday: 7 };

  it('moves a day with the side arrows and a week with up and down', () => {
    expect(moveDay('2026-03-31', 'ArrowRight', at)).toBe('2026-04-01');
    expect(moveDay('2026-03-01', 'ArrowLeft', at)).toBe('2026-02-28');
    expect(moveDay('2026-03-03', 'ArrowDown', at)).toBe('2026-03-10');
    expect(moveDay('2026-03-03', 'ArrowUp', at)).toBe('2026-02-24');
  });

  it('goes to the ends of the week with Home and End, by the locale\'s first weekday', () => {
    // Wednesday 4 March 2026.
    expect(moveDay('2026-03-04', 'Home', at)).toBe('2026-03-01');
    expect(moveDay('2026-03-04', 'End', at)).toBe('2026-03-07');
    expect(moveDay('2026-03-04', 'Home', { year: 2026, firstWeekday: 1 })).toBe('2026-03-02');
    expect(moveDay('2026-03-04', 'End', { year: 2026, firstWeekday: 1 })).toBe('2026-03-08');
  });

  it('moves a month with Page Up and Page Down, keeping to the month\'s last day', () => {
    expect(moveDay('2026-01-31', 'PageDown', at)).toBe('2026-02-28');
    expect(moveDay('2026-03-15', 'PageUp', at)).toBe('2026-02-15');
  });

  it('stays inside the year and ignores other keys', () => {
    expect(moveDay('2026-12-31', 'ArrowRight', at)).toBeNull();
    expect(moveDay('2026-01-03', 'ArrowUp', at)).toBeNull();
    expect(moveDay('2026-12-15', 'PageDown', at)).toBeNull();
    expect(moveDay('2026-01-01', 'Home', at)).toBeNull();
    expect(moveDay('2026-05-05', 'Enter', at)).toBeNull();
  });
});

describe('holidaysOnLayers', () => {
  it('keeps the holidays whose layer is on', () => {
    const all = [holiday('2026-01-01', 'national'), holiday('2026-07-09', 'subdivision'), holiday('2026-12-24', 'employer', 'organization')];
    expect(holidaysOnLayers(all, ['national', 'employer']).map(day => day.date)).toEqual(['2026-01-01', '2026-12-24']);
    expect(holidaysOnLayers(all, [])).toEqual([]);
  });
});

describe('cellOf', () => {
  it('finds a day of the grid, and nothing outside its year', () => {
    const grid = yearGrid(2026, 'pt-BR', { restDays: [7], holidays: [holiday('2026-04-21', 'national')] });
    expect(cellOf(grid, '2026-04-21')).toMatchObject({ kind: 'holiday', weekday: 2 });
    expect(cellOf(grid, '2026-12-31')).toMatchObject({ day: 31 });
    expect(cellOf(grid, '2027-04-21')).toBeNull();
  });
});
