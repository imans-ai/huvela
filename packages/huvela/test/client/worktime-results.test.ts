/**
 * The pure helpers of the results screens (`app/areas/worktime/results/types.ts`): where each part
 * of a day sits on its bar, the hour ticks, the findings someone should look at, and months.
 */
import { describe, expect, it } from 'vitest';
import { type DayView, type FindingView, dayBar, hourTicks, openFindings, shiftMonth } from '../../app/areas/worktime/results/types';

const finding = (kind: string, severity: FindingView['severity'], acknowledged = false): FindingView => ({
  kind, severity, anchor: 'day', fingerprint: kind, params: {}, pack: false, acknowledged, acknowledgeable: true,
});

const day: Pick<DayView, 'window' | 'slices' | 'marks' | 'derivedMarks' | 'orphans' | 'expected'> = {
  window: { from: '2026-11-10T03:00:00Z', to: '2026-11-11T03:00:00Z' },
  slices: [
    { from: '2026-11-10T11:00:00Z', to: '2026-11-10T15:00:00Z', kind: 'worked', tags: { night: false, dayKind: 'normal', band: 'regular', source: 'punched' } },
    { from: '2026-11-10T15:00:00Z', to: '2026-11-10T15:30:00Z', kind: 'break', tags: { night: false, dayKind: 'normal', source: 'punched' } },
    { from: '2026-11-10T15:30:00Z', to: '2026-11-10T21:00:00Z', kind: 'worked', tags: { night: false, dayKind: 'normal', band: 'overtime_band_1', source: 'punched' } },
  ],
  marks: [
    { id: 'b', at: '2026-11-10T15:00:00Z', source: 'original', journalId: 'b', direction: null, annotations: [] },
    { id: 'a', at: '2026-11-10T11:00:00Z', source: 'original', journalId: 'a', direction: null, annotations: [] },
    { id: 'c', at: '2026-11-10T15:30:00Z', source: 'original', journalId: 'c', direction: null, annotations: [] },
  ],
  derivedMarks: [],
  orphans: ['c'],
  expected: {
    date: '2026-11-10',
    state: 'known',
    reason: null,
    kind: 'work',
    controlMode: 'punch',
    zone: 'America/Sao_Paulo',
    segments: [{ kind: 'work', from: '2026-11-10T11:00:00Z', to: '2026-11-10T15:00:00Z', paid: true }, { kind: 'break', from: '2026-11-10T15:00:00Z', to: '2026-11-10T16:00:00Z', paid: false }],
    contractualSeconds: 4 * 3600,
    excusedSeconds: 0,
    remainingSeconds: 4 * 3600,
    holiday: null,
    flexible: false,
    excused: [{ from: '2026-11-10T16:00:00Z', to: '2026-11-10T18:00:00Z', wholeDay: false, reasonClass: 'medical_appointment', provisional: false }],
    holidayWorkExpected: false,
  },
};

describe('the day bar', () => {
  it('places the slices, the expected work and the absence as shares of the window, and the marks in time order', () => {
    const { parts, ticks } = dayBar(day);
    const expected = parts.filter(part => part.lane === 'expected');
    expect(expected.map(part => part.tone)).toEqual(['expected', 'excused']);
    expect(expected[0]!.left).toBeCloseTo((8 / 24) * 100);
    expect(expected[0]!.width).toBeCloseTo((4 / 24) * 100);
    expect(expected[1]!.left).toBeCloseTo((13 / 24) * 100);
    expect(expected[1]!.width).toBeCloseTo((2 / 24) * 100);
    expect(parts.filter(part => part.lane === 'actual').map(part => [part.tone, part.label, part.seconds])).toEqual([
      ['worked', 'regular', 4 * 3600],
      ['break', 'break', 1800],
      ['overtime', 'overtime_band_1', 5.5 * 3600],
    ]);
    expect(ticks.map(tick => [tick.id, tick.orphan])).toEqual([['a', false], ['b', false], ['c', true]]);
    expect(ticks[0]!.left).toBeCloseTo((8 / 24) * 100);
  });

  it('labels the axis every six hours in the day\'s zone', () => {
    expect(hourTicks(day.window, 'America/Sao_Paulo').map(tick => tick.label)).toEqual(['00:00', '06:00', '12:00', '18:00', '00:00']);
  });
});

describe('findings and months', () => {
  it('keeps what someone should look at, worst first', () => {
    const open = openFindings([finding('short_break', 'warning'), finding('within_tolerance', 'info'), finding('odd_marks', 'blocks_closing'), finding('late', 'needs_treatment', true)]);
    expect(open.map(item => item.kind)).toEqual(['odd_marks', 'short_break']);
  });

  it('shifts a month across years', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
});
