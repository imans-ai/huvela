/**
 * The pure part of the visual primitives: the time scale of `LaneTimeline` (dates to columns and
 * back, spans, ticks, the fitted scale), its keyboard neighbours, row stacking and list twin, and
 * the default selection of `StageTrack`.
 */
import { describe, expect, it } from 'vitest';
import { type Lane, firstItem, laneItems, neighbour, stackRows, twinDays } from '../../app/kernel/visual/lanes';
import { type Stage, defaultStage, reachedIndex } from '../../app/kernel/visual/stages';
import { columnCount, columnOf, dateOfColumn, fitScale, snapRange, spanOf, ticksFor } from '../../app/kernel/visual/timeline-scale';

const year2026 = { from: '2026-01-01', to: '2027-01-01' };

describe('the time scale', () => {
  it('counts a column per day, and per seven days under the year scale', () => {
    expect(columnCount('month', year2026)).toBe(365);
    expect(columnCount('day', { from: '2026-03-01', to: '2026-03-02' })).toBe(1);
    expect(columnCount('year', { from: '2022-01-01', to: '2027-01-01' })).toBe(261);
  });

  it('puts a date on the line its column starts, clamped to the range', () => {
    expect(columnOf('2026-01-01', 'month', year2026)).toBe(1);
    expect(columnOf('2026-02-01', 'month', year2026)).toBe(32);
    expect(columnOf('2025-06-01', 'month', year2026)).toBe(1);
    expect(columnOf('2027-03-01', 'month', year2026)).toBe(366);
    // Under the year scale a week is one column: two dates of the same week share it.
    const years = { from: '2022-01-03', to: '2027-01-04' };
    expect(columnOf('2024-05-06', 'year', years)).toBe(columnOf('2024-05-09', 'year', years));
    expect(columnOf('2024-05-13', 'year', years)).toBe(columnOf('2024-05-06', 'year', years) + 1);
  });

  it('turns a column back into its first day, for a placement layer', () => {
    expect(dateOfColumn(32, 'month', year2026)).toBe('2026-02-01');
    expect(dateOfColumn(columnOf('2026-08-17', 'week', year2026), 'week', year2026)).toBe('2026-08-17');
    expect(dateOfColumn(2, 'year', year2026)).toBe('2026-01-08');
    expect(dateOfColumn(0, 'day', year2026)).toBe('2026-01-01');
    expect(dateOfColumn(1000, 'day', year2026)).toBe('2026-12-31');
  });

  it('spans a half-open interval, at least one column wide, and says where it was cut', () => {
    expect(spanOf('2026-02-01', '2026-03-01', 'month', year2026)).toEqual({ start: 32, end: 60, clippedStart: false, clippedEnd: false });
    expect(spanOf('2025-02-01', null, 'month', year2026)).toEqual({ start: 1, end: 366, clippedStart: true, clippedEnd: true });
    expect(spanOf('2026-12-01', '2027-02-01', 'month', year2026)).toEqual({ start: 335, end: 366, clippedStart: false, clippedEnd: true });
    expect(spanOf('2026-05-05', '2026-05-06', 'year', year2026)).toMatchObject({ end: expect.any(Number) });
    const one = spanOf('2026-05-05', '2026-05-06', 'year', year2026)!;
    expect(one.end - one.start).toBe(1);
    expect(spanOf('2025-01-01', '2026-01-01', 'month', year2026)).toBeNull();
    expect(spanOf('2027-01-01', null, 'month', year2026)).toBeNull();
    expect(spanOf('2026-05-05', '2026-05-05', 'month', year2026)).toBeNull();
  });

  it('labels ticks in the locale, on the first day of each unit inside the range', () => {
    const months = ticksFor('month', { from: '2025-11-15', to: '2026-03-01' }, 'en');
    expect(months.map(tick => tick.date)).toEqual(['2025-12-01', '2026-01-01', '2026-02-01']);
    expect(months.map(tick => tick.label)).toEqual(['Dec 2025', 'Jan 2026', 'Feb']);
    expect(months[0]!.column).toBe(17);
    expect(ticksFor('year', { from: '2022-01-01', to: '2025-01-01' }, 'pt-BR').map(tick => tick.label)).toEqual(['2022', '2023', '2024']);
    expect(ticksFor('week', { from: '2026-11-11', to: '2026-11-25' }, 'en').map(tick => tick.date)).toEqual(['2026-11-16', '2026-11-23']);
    expect(ticksFor('day', { from: '2026-11-11', to: '2026-11-13' }, 'es').map(tick => tick.label)).toEqual(['11', '12']);
  });

  it('snaps a range to whole units and fits a scale to its length', () => {
    expect(snapRange({ from: '2021-07-15', to: '2026-11-15' }, 'year')).toEqual({ from: '2021-01-01', to: '2027-01-01' });
    expect(snapRange({ from: '2026-03-10', to: '2026-04-01' }, 'month')).toEqual({ from: '2026-03-01', to: '2026-04-01' });
    expect(snapRange({ from: '2026-11-11', to: '2026-11-12' }, 'week')).toEqual({ from: '2026-11-09', to: '2026-11-16' });
    expect(fitScale({ from: '2021-07-15', to: '2026-11-15' })).toBe('year');
    expect(fitScale({ from: '2026-01-01', to: '2026-07-01' })).toBe('month');
    expect(fitScale({ from: '2026-01-01', to: '2026-02-01' })).toBe('week');
    expect(fitScale({ from: '2026-01-01', to: '2026-01-10' })).toBe('day');
  });
});

const lanes: Lane[] = [
  {
    id: 'a',
    label: 'Lane A',
    segments: [
      { id: 'a1', from: '2024-01-01', to: '2025-01-01', label: 'A one', tone: 'primary' },
      { id: 'a2', from: '2025-01-01', to: null, label: 'A two', tone: 'primary' },
    ],
    markers: [{ id: 'm1', on: '2025-01-01', label: 'Change' }],
  },
  { id: 'empty', label: 'Empty', segments: [] },
  {
    id: 'b',
    label: 'Lane B',
    segments: [
      { id: 'b1', from: '2024-01-01', to: '2024-06-01', label: 'B one', tone: 'info' },
      { id: 'b2', from: '2024-06-01', to: null, label: 'B two', tone: 'info' },
    ],
  },
];

describe('the lanes', () => {
  it('walks a lane by date, a segment before a marker of the same day', () => {
    expect(laneItems(lanes[0]!).map(entry => entry.item.id)).toEqual(['a1', 'a2', 'm1']);
    expect(firstItem(lanes)).toBe('a1');
    expect(firstItem([{ id: 'x', label: 'X', segments: [] }])).toBeNull();
  });

  it('moves the focus along a lane and to the nearest item of the next lane with items', () => {
    expect(neighbour(lanes, 'a1', 'ArrowRight')).toBe('a2');
    expect(neighbour(lanes, 'a1', 'ArrowLeft')).toBeNull();
    expect(neighbour(lanes, 'a1', 'End')).toBe('m1');
    expect(neighbour(lanes, 'm1', 'Home')).toBe('a1');
    expect(neighbour(lanes, 'm1', 'ArrowRight')).toBeNull();
    // Down skips the empty lane and lands on the item of lane B that holds on the marker's date.
    expect(neighbour(lanes, 'm1', 'ArrowDown')).toBe('b2');
    expect(neighbour(lanes, 'b1', 'ArrowUp')).toBe('a1');
    expect(neighbour(lanes, 'a1', 'ArrowUp')).toBeNull();
    expect(neighbour(lanes, 'unknown', 'ArrowDown')).toBeNull();
  });

  it('stacks overlapping intervals into rows', () => {
    expect(stackRows([{ start: 1, end: 5 }, { start: 3, end: 6 }, { start: 5, end: 7 }, { start: 6, end: 8 }])).toEqual([0, 1, 0, 1]);
  });

  it('lists what starts or happens on each day, newest first, for the list twin', () => {
    const days = twinDays(lanes);
    expect(days.map(day => day.on)).toEqual(['2025-01-01', '2024-06-01', '2024-01-01']);
    expect(days[0]!.items.map(entry => [entry.laneLabel, entry.kind, entry.item.id])).toEqual([['Lane A', 'segment', 'a2'], ['Lane A', 'marker', 'm1']]);
    expect(days[2]!.items.map(entry => entry.item.id)).toEqual(['a1', 'b1']);
    expect(twinDays(lanes, 'asc')[0]!.on).toBe('2024-01-01');
  });
});

describe('the stage track', () => {
  const stage = (id: string, state: Stage['state']): Stage => ({ id, label: id, state });

  it('opens on the current stage, else the last one reached', () => {
    expect(defaultStage([stage('a', 'done'), stage('b', 'current'), stage('c', 'waiting')])).toBe('b');
    expect(defaultStage([stage('a', 'done'), stage('b', 'blocked')])).toBe('b');
    expect(defaultStage([stage('a', 'done'), stage('b', 'skipped'), stage('c', 'done')])).toBe('c');
    expect(defaultStage([stage('a', 'waiting')])).toBe('a');
    expect(defaultStage([])).toBeNull();
  });

  it('draws the stages before the one reached as completed', () => {
    expect(reachedIndex([stage('a', 'done'), stage('b', 'current'), stage('c', 'waiting')])).toBe(1);
    expect(reachedIndex([stage('a', 'done'), stage('b', 'skipped'), stage('c', 'done')])).toBe(2);
    expect(reachedIndex([stage('a', 'waiting')])).toBe(-1);
  });
});
