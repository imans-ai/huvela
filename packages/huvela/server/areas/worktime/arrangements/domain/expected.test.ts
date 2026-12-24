/**
 * The Expected Day's layering: the pattern on its anchor, the Planned Shift, the holiday and the
 * template's holiday treatment, the excused intervals, and every reason a day is `unknown` rather
 * than zero.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../../kernel/time';
import { type AbsenceInterval, type ExpectedInput, resolveExpectedDay } from './expected';
import type { ScheduleContent, ShiftTemplateContent } from './schedules';

const day = (text: string) => LocalDate.parse(text);
const at = (time: string, next: 0 | 1 = 0) => ({ day: next, time: LocalTime.parse(time) });
const SAO_PAULO = TimeZone.parse('America/Sao_Paulo');
const R = 'relationship-1' as Id;
const OFFICE = 'template-office' as Id;
const TWELVE = 'template-twelve' as Id;

const office: ShiftTemplateContent = {
  segments: [
    { kind: 'work', from: at('08:00'), to: at('12:00') },
    { kind: 'break', from: at('12:00'), to: at('13:00'), durationSeconds: 3600, paid: false, recording: 'punched' },
    { kind: 'work', from: at('13:00'), to: at('17:00') },
  ],
  attribution: 'start_date',
  punchWindow: { leadSeconds: 3600, lagSeconds: 1800 },
  holidayTreatment: 'off',
};
const twelve: ShiftTemplateContent = { ...office, segments: [{ kind: 'work', from: at('07:00'), to: at('19:00') }], holidayTreatment: 'worked_as_normal' };
const week: ScheduleContent = { kind: 'pattern', cycle: [OFFICE, OFFICE, OFFICE, OFFICE, OFFICE, null, null] };

function input(over: Partial<ExpectedInput> = {}): ExpectedInput {
  return {
    relationshipId: R,
    date: day('2026-11-11'),
    zone: SAO_PAULO,
    arrangement: { rowId: 'row-1' as Id, scheduleVersionId: 'version-1' as Id, controlMode: 'punch' },
    schedule: { versionId: 'version-1' as Id, content: week },
    templates: new Map([[OFFICE, office], [TWELVE, twelve]]),
    anchor: day('2026-11-09'),
    planned: null,
    holiday: null,
    calendarVersions: ['br@2026.11.1:calendar.holidays#2026.1'],
    absences: { state: 'no_source' },
    ...over,
  };
}

const absence = (over: Partial<AbsenceInterval> = {}): AbsenceInterval => ({
  relationshipId: R, date: day('2026-11-11'), wholeDay: true, from: null, to: null, paid: true, countsAsWorked: false, reasonClass: 'sick_leave', sourceRef: 'absence-1', provisional: false, ...over,
});

describe('the pattern on its anchor', () => {
  it('expects the template on a working day of the week, in instants of the zone, with its punch window', () => {
    const expected = resolveExpectedDay(input());
    expect(expected).toMatchObject({ state: 'known', kind: 'work', contractualSeconds: 8 * 3600, remainingSeconds: 8 * 3600, holiday: null });
    expect(expected.segments.map(segment => [segment.kind, segment.from, segment.to])).toEqual([
      ['work', '2026-11-11T11:00:00.000Z', '2026-11-11T15:00:00.000Z'],
      ['break', '2026-11-11T15:00:00.000Z', '2026-11-11T16:00:00.000Z'],
      ['work', '2026-11-11T16:00:00.000Z', '2026-11-11T20:00:00.000Z'],
    ]);
    expect(expected.punchWindow).toEqual({ from: '2026-11-11T10:00:00.000Z', to: '2026-11-11T20:30:00.000Z' });
    expect(expected.pins).toMatchObject({ arrangementRowId: 'row-1', scheduleVersionId: 'version-1', templateVersionId: OFFICE });
  });

  it('rests on the cycle\'s rest days', () => {
    expect(resolveExpectedDay(input({ date: day('2026-11-14') }))).toMatchObject({ state: 'known', kind: 'rest', contractualSeconds: 0 });
  });

  it('follows the Crew\'s anchor for a 12x36 cycle', () => {
    const cycle: ScheduleContent = { kind: 'pattern', cycle: [TWELVE, null] };
    const on = (date: string, anchor: string) => resolveExpectedDay(input({ date: day(date), anchor: day(anchor), schedule: { versionId: 'version-2' as Id, content: cycle } })).kind;
    expect([on('2026-11-09', '2026-11-09'), on('2026-11-10', '2026-11-09'), on('2026-11-11', '2026-11-09')]).toEqual(['work', 'rest', 'work']);
    expect([on('2026-11-09', '2026-11-10'), on('2026-11-10', '2026-11-10')]).toEqual(['rest', 'work']);
  });

  it('expects a night shift on the day it starts, ending the next morning', () => {
    const night: ShiftTemplateContent = { ...office, segments: [{ kind: 'work', from: at('22:00'), to: at('05:20', 1) }] };
    const expected = resolveExpectedDay(input({ templates: new Map([[OFFICE, night]]) }));
    expect(expected.segments[0]).toMatchObject({ from: '2026-11-12T01:00:00.000Z', to: '2026-11-12T08:20:00.000Z' });
    expect(expected.contractualSeconds).toBe(7 * 3600 + 20 * 60);
  });

  it('takes a published Planned Shift over the pattern', () => {
    const expected = resolveExpectedDay(input({ date: day('2026-11-14'), planned: { rosterVersionId: 'roster-1' as Id, kind: 'work', templateVersionId: TWELVE, template: twelve, label: null } }));
    expect(expected).toMatchObject({ kind: 'work', contractualSeconds: 12 * 3600, pins: { rosterVersionId: 'roster-1' } });
  });
});

describe('holidays over the plan', () => {
  it('gives a working day off when the template says so', () => {
    expect(resolveExpectedDay(input({ holiday: { name: 'huvela.pack.br.calendar.holidays.republic' } }))).toMatchObject({
      kind: 'holiday', contractualSeconds: 0, segments: [], punchWindow: null, holiday: { treatment: 'off' },
    });
  });

  it('keeps a 12x36 day as a normal working day', () => {
    const cycle: ScheduleContent = { kind: 'pattern', cycle: [TWELVE, null] };
    expect(resolveExpectedDay(input({ anchor: day('2026-11-11'), schedule: { versionId: 'version-2' as Id, content: cycle }, holiday: { name: null } }))).toMatchObject({
      kind: 'work', contractualSeconds: 12 * 3600, holidayWorkExpected: false, holiday: { treatment: 'worked_as_normal' },
    });
  });

  it('expects holiday work when the template is worked as a holiday', () => {
    const templates = new Map([[OFFICE, { ...office, holidayTreatment: 'worked_as_holiday' as const }]]);
    expect(resolveExpectedDay(input({ templates, holiday: { name: null } }))).toMatchObject({ kind: 'holiday', holidayWorkExpected: true, contractualSeconds: 8 * 3600 });
  });

  it('marks a rest day that is a holiday', () => {
    expect(resolveExpectedDay(input({ date: day('2026-11-15'), holiday: { name: null } }))).toMatchObject({ kind: 'holiday', contractualSeconds: 0 });
  });

  it('is unknown past the calendar\'s coverage, never a working day by default', () => {
    expect(resolveExpectedDay(input({ holiday: 'stale' }))).toMatchObject({ state: 'unknown', reason: 'calendar_stale' });
  });
});

describe('absences', () => {
  it('says in its provenance that no absence source answered, without being unknown', () => {
    const expected = resolveExpectedDay(input());
    expect(expected.state).toBe('known');
    expect(expected.provenance).toContainEqual({ layer: 'absences', ref: null, note: 'no_source' });
  });

  it('excuses a whole day', () => {
    expect(resolveExpectedDay(input({ absences: { state: 'known', intervals: [absence()] } }))).toMatchObject({
      excusedSeconds: 8 * 3600, remainingSeconds: 0, pins: { absenceRefs: ['absence-1'] },
    });
  });

  it('excuses only the work a partial absence overlaps', () => {
    const partial = absence({ wholeDay: false, from: Instant.parse('2026-11-11T14:00:00.000Z'), to: Instant.parse('2026-11-11T17:00:00.000Z') });
    expect(resolveExpectedDay(input({ absences: { state: 'known', intervals: [partial] } }))).toMatchObject({ excusedSeconds: 2 * 3600, remainingSeconds: 6 * 3600 });
  });

  it('ignores another relationship\'s and another day\'s absences', () => {
    const others = [absence({ relationshipId: 'other' as Id }), absence({ date: day('2026-11-12') })];
    expect(resolveExpectedDay(input({ absences: { state: 'known', intervals: others } })).excusedSeconds).toBe(0);
  });

  it('is unknown when the source cannot answer', () => {
    expect(resolveExpectedDay(input({ absences: { state: 'unavailable' } }))).toMatchObject({ state: 'unknown', reason: 'absences_unavailable' });
  });
});

describe('days without an expectation', () => {
  it('is unknown without an Arrangement, for a rostered schedule without a published roster, and for an untracked relationship', () => {
    expect(resolveExpectedDay(input({ arrangement: null }))).toMatchObject({ state: 'unknown', reason: 'no_arrangement', contractualSeconds: 0 });
    expect(resolveExpectedDay(input({ schedule: { versionId: 'version-3' as Id, content: { kind: 'rostered' } } }))).toMatchObject({ state: 'unknown', reason: 'roster_unpublished' });
    expect(resolveExpectedDay(input({ arrangement: 'not_tracked' }))).toMatchObject({ state: 'unknown', reason: 'not_tracked' });
    expect(resolveExpectedDay(input({ schedule: null }))).toMatchObject({ state: 'unknown', reason: 'schedule_missing' });
  });

  it('expects nothing fixed as worked or when exempt', () => {
    expect(resolveExpectedDay(input({ schedule: { versionId: 'version-4' as Id, content: { kind: 'as_worked' } } }))).toMatchObject({ state: 'known', kind: 'open', contractualSeconds: 0 });
    expect(resolveExpectedDay(input({ arrangement: { rowId: 'row-1' as Id, scheduleVersionId: 'version-1' as Id, controlMode: 'exempt' } }))).toMatchObject({ kind: 'open', controlMode: 'exempt' });
  });

  it('expects a flexible target with its core window', () => {
    const flexible: ScheduleContent = { kind: 'flexible', targets: [28_800, 28_800, 28_800, 28_800, 21_600, 0, 0], coreWindow: { from: LocalTime.parse('10:00'), to: LocalTime.parse('16:00') } };
    expect(resolveExpectedDay(input({ date: day('2026-11-13'), schedule: { versionId: 'version-5' as Id, content: flexible } }))).toMatchObject({
      kind: 'work', flexible: true, contractualSeconds: 21_600, segments: [], coreWindow: { from: '2026-11-13T13:00:00.000Z', to: '2026-11-13T19:00:00.000Z' },
    });
    expect(resolveExpectedDay(input({ date: day('2026-11-14'), schedule: { versionId: 'version-5' as Id, content: flexible } })).kind).toBe('rest');
  });
});
