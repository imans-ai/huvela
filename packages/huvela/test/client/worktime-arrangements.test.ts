/**
 * The pure helpers of the schedules page and the Time tab (`app/areas/worktime/arrangements`): form
 * states to the routes' inputs, hours as people read them, and the Movement step's id.
 */
import { describe, expect, it } from 'vitest';
import { scheduleInput, scheduleState, templateInput, templateState } from '../../app/areas/worktime/arrangements/forms';
import { ARRANGEMENT_STEP, contractualOf, hoursOf, wallLabel } from '../../app/areas/worktime/arrangements/types';
import { stepGroupCode } from '../../app/areas/people/movements/engine/types';

describe('the schedules page\'s forms', () => {
  it('turns a new template\'s default state into segments in wall time with the punch window in seconds', () => {
    const input = templateInput({ ...templateState(null), code: ' escritorio ', name: 'Escritório', leadMinutes: 30, lagMinutes: 45 });
    expect(input).toMatchObject({ code: 'escritorio', name: 'Escritório', content: { punchWindow: { leadSeconds: 1800, lagSeconds: 2700 }, holidayTreatment: 'off' } });
    expect(input.content.segments).toEqual([
      { kind: 'work', from: { day: 0, time: '08:00:00' }, to: { day: 0, time: '12:00:00' } },
      { kind: 'break', from: { day: 0, time: '12:00:00' }, to: { day: 0, time: '13:00:00' }, durationSeconds: 3600, paid: false, recording: 'punched' },
      { kind: 'work', from: { day: 0, time: '13:00:00' }, to: { day: 0, time: '17:00:00' } },
    ]);
    expect(contractualOf(input.content)).toBe(8 * 3600);
  });

  it('keeps a night segment on the next day', () => {
    const state = templateState(null);
    const input = templateInput({ ...state, segments: [{ ...state.segments[0]!, from: '22:00', to: '05:20', toNextDay: true }] });
    expect(input.content.segments[0]).toEqual({ kind: 'work', from: { day: 0, time: '22:00:00' }, to: { day: 1, time: '05:20:00' } });
    expect(contractualOf(input.content)).toBe(7 * 3600 + 20 * 60);
  });

  it('turns rest days into null and hours per weekday into seconds', () => {
    const pattern = scheduleState(null);
    expect(scheduleInput({ ...pattern, code: 'semana', name: 'Semana', cycle: ['t1', 't1', '', 't1', 't1', '', ''] }).content).toEqual({ kind: 'pattern', cycle: ['t1', 't1', null, 't1', 't1', null, null] });
    expect(scheduleInput({ ...pattern, kind: 'flexible', targets: [8, 8, 8, 8, 7.5, 0, 0], coreFrom: '10:00', coreTo: '16:00' }).content)
      .toEqual({ kind: 'flexible', targets: [28_800, 28_800, 28_800, 28_800, 27_000, 0, 0], coreWindow: { from: '10:00:00', to: '16:00:00' } });
    expect(scheduleInput({ ...pattern, kind: 'as_worked' }).content).toEqual({ kind: 'as_worked' });
  });
});

describe('the helpers of the screens', () => {
  it('reads seconds as hours and minutes, and wall times with their day', () => {
    expect(hoursOf(44 * 3600)).toBe('44 h');
    expect(hoursOf(8 * 3600 + 48 * 60)).toBe('8 h 48 min');
    expect(hoursOf(null)).toBe('—');
    expect(wallLabel({ day: 1, time: '05:20:00' })).toBe('05:20 (+1)');
  });

  it('sends the Movement step\'s value under the worktime.arrangement group', () => {
    expect(stepGroupCode(ARRANGEMENT_STEP)).toBe('worktime.arrangement');
  });
});
