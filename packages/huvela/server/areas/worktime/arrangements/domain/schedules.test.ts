/**
 * Work Schedules and Shift Templates as values: the structural checks, the contractual seconds, the
 * average week, and where a cycle starts.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { LocalDate, LocalTime } from '../../../../kernel/time';
import {
  type ShiftTemplateContent, checkSchedule, checkTemplate, cycleIndex, defaultAnchor, templateSeconds, templatesOf, weeklySeconds,
} from './schedules';

const day = (text: string) => LocalDate.parse(text);
const at = (time: string, next: 0 | 1 = 0) => ({ day: next, time: LocalTime.parse(time) });
const OFFICE: ShiftTemplateContent = {
  segments: [
    { kind: 'work', from: at('08:00'), to: at('12:00') },
    { kind: 'break', from: at('12:00'), to: at('13:00'), durationSeconds: 3600, paid: false, recording: 'punched' },
    { kind: 'work', from: at('13:00'), to: at('17:48') },
  ],
  attribution: 'start_date',
  punchWindow: { leadSeconds: 7200, lagSeconds: 7200 },
  holidayTreatment: 'off',
};
const NIGHT: ShiftTemplateContent = {
  ...OFFICE,
  segments: [
    { kind: 'work', from: at('22:00'), to: at('01:00', 1) },
    { kind: 'break', from: at('01:00', 1), to: at('02:00', 1), durationSeconds: 3600, paid: false, recording: 'pre_assigned' },
    { kind: 'work', from: at('02:00', 1), to: at('05:20', 1) },
  ],
};
const T = 'template-office' as Id;
const N = 'template-night' as Id;

describe('a cycle\'s day 0', () => {
  it('starts a weekly cycle on the Monday of the effective week', () => {
    expect(defaultAnchor(7, day('2026-11-12'))).toBe('2026-11-09');
    expect(defaultAnchor(14, day('2026-11-15'))).toBe('2026-11-09');
    expect(defaultAnchor(7, day('2026-11-09'))).toBe('2026-11-09');
  });

  it('starts any other cycle on the effective date', () => {
    expect(defaultAnchor(2, day('2026-11-12'))).toBe('2026-11-12');
    expect(defaultAnchor(6, day('2026-11-12'))).toBe('2026-11-12');
  });

  it('places a date in the cycle, before the anchor too', () => {
    expect(cycleIndex(day('2026-11-09'), day('2026-11-09'), 7)).toBe(0);
    expect(cycleIndex(day('2026-11-09'), day('2026-11-15'), 7)).toBe(6);
    expect(cycleIndex(day('2026-11-09'), day('2026-11-08'), 7)).toBe(6);
    expect(cycleIndex(day('2026-11-09'), day('2026-11-12'), 2)).toBe(1);
  });
});

describe('a Shift Template', () => {
  it('counts work minus unpaid breaks', () => {
    expect(templateSeconds(OFFICE)).toBe(8 * 3600 + 48 * 60);
    expect(templateSeconds(NIGHT)).toBe(6 * 3600 + 20 * 60);
    expect(templateSeconds({ ...OFFICE, segments: OFFICE.segments.map(segment => (segment.kind === 'break' ? { ...segment, paid: true } : segment)) })).toBe(9 * 3600 + 48 * 60);
  });

  it('accepts a shift that crosses midnight', () => {
    expect(checkTemplate(NIGHT)).toEqual([]);
  });

  it('refuses segments out of order, overlapping, a break outside the work and a shift without work', () => {
    expect(checkTemplate({ ...OFFICE, segments: [{ kind: 'work', from: at('12:00'), to: at('08:00') }] })).toEqual([{ field: ['segments', 0], rule: 'segment_order' }]);
    expect(checkTemplate({ ...OFFICE, segments: [{ kind: 'work', from: at('08:00'), to: at('12:00') }, { kind: 'work', from: at('11:00'), to: at('13:00') }] }))
      .toEqual([{ field: ['segments', 1], rule: 'segment_overlap' }]);
    expect(checkTemplate({ ...OFFICE, segments: [{ kind: 'work', from: at('08:00'), to: at('12:00') }, { kind: 'break', from: at('12:00'), to: at('13:00'), durationSeconds: 3600, paid: false, recording: 'punched' }] }))
      .toEqual([{ field: ['segments', 1], rule: 'break_outside_work' }]);
    expect(checkTemplate({ ...OFFICE, segments: [{ kind: 'standby', from: at('08:00'), to: at('12:00'), location: 'remote' }] })).toEqual([{ field: ['segments'], rule: 'template_needs_work' }]);
    expect(checkTemplate({ ...OFFICE, punchWindow: { leadSeconds: 7 * 3600, lagSeconds: 0 } })).toEqual([{ field: ['punchWindow', 'leadSeconds'], rule: 'punch_window' }]);
  });
});

describe('a Work Schedule', () => {
  it('averages a cycle over a week', () => {
    const office = { kind: 'pattern' as const, cycle: [T, T, T, T, T, null, null] };
    expect(weeklySeconds(office, new Map([[T, OFFICE]]))).toBe(44 * 3600);
    const twelve: ShiftTemplateContent = { ...OFFICE, segments: [{ kind: 'work', from: at('07:00'), to: at('19:00') }] };
    expect(weeklySeconds({ kind: 'pattern', cycle: [T, null] }, new Map([[T, twelve]]))).toBe(42 * 3600);
    expect(weeklySeconds({ kind: 'flexible', targets: [28_800, 28_800, 28_800, 28_800, 28_800, 0, 0], coreWindow: null }, new Map())).toBe(40 * 3600);
    expect(weeklySeconds({ kind: 'rostered' }, new Map())).toBeNull();
    expect(weeklySeconds({ kind: 'as_worked' }, new Map())).toBeNull();
  });

  it('lists the template versions a pattern pins, once each', () => {
    expect(templatesOf({ kind: 'pattern', cycle: [T, N, T, null] })).toEqual([T, N]);
    expect(templatesOf({ kind: 'flexible', targets: [0, 0, 0, 0, 0, 0, 0], coreWindow: null })).toEqual([]);
  });

  it('refuses a cycle without work, an unknown template, a week of targets that is not seven days and a core window backwards', () => {
    expect(checkSchedule({ kind: 'pattern', cycle: [null, null] }, new Set())).toEqual([{ field: ['cycle'], rule: 'cycle_without_work' }]);
    expect(checkSchedule({ kind: 'pattern', cycle: [N] }, new Set([T]))).toEqual([{ field: ['cycle', 0], rule: 'unknown_template' }]);
    expect(checkSchedule({ kind: 'flexible', targets: [3600], coreWindow: null }, new Set())).toEqual([{ field: ['targets'], rule: 'targets_week' }]);
    expect(checkSchedule({ kind: 'flexible', targets: [3600, 0, 0, 0, 0, 0, 0], coreWindow: { from: LocalTime.parse('16:00'), to: LocalTime.parse('10:00') } }, new Set()))
      .toEqual([{ field: ['coreWindow'], rule: 'core_window' }]);
    expect(checkSchedule({ kind: 'rostered' }, new Set())).toEqual([]);
  });
});
