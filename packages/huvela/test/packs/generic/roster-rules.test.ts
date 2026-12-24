/**
 * The `generic` checks of a roster publication: the structural blocks and the warnings that need no
 * law always; rest, weekly rest, consecutive days and hours only against what a Company Policy sets;
 * nothing about minors (it knows no law).
 */
import { describe, expect, it } from 'vitest';
import { type CheckedShift, type MemberCheck, type RosterCheck, shiftSegments } from '../../../server/areas/worktime/ports';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate, LocalTime, TimeZone } from '../../../server/kernel/time';
import { validateGenericRoster } from '../../../server/packs/generic/worktime/roster-rules';

const ZONE = TimeZone.parse('Europe/Lisbon');
const R = 'relationship-1' as Id;
const day = (text: string) => LocalDate.parse(text);

function shift(date: string, from: string, to: string): CheckedShift {
  const segments = shiftSegments({
    segments: [{ kind: 'work', from: { day: 0, time: LocalTime.parse(from) }, to: { day: 0, time: LocalTime.parse(to) } }],
    attribution: 'start_date',
    punchWindow: { leadSeconds: 0, lagSeconds: 0 },
    holidayTreatment: 'off',
  }, day(date), ZONE);
  return { relationshipId: R, date: day(date), kind: 'work', segments, workSeconds: LocalTime.secondOfDay(LocalTime.parse(to)) - LocalTime.secondOfDay(LocalTime.parse(from)) };
}

function check(shifts: readonly CheckedShift[], over: Partial<MemberCheck> = {}): RosterCheck {
  return {
    from: day('2026-11-16'),
    to: day('2026-11-22'),
    weekStartsOn: 1,
    shifts,
    members: [{
      relationshipId: R, zone: ZONE, start: day('2024-01-02'), end: null, withoutArrangement: [], absences: [], constraints: [], before: [],
      contract: { weeklySeconds: null, subtype: null }, parameters: { values: {}, unresolved: [] }, ...over,
    }],
  };
}

const codes = (input: RosterCheck) => validateGenericRoster(input).map(item => [item.code, item.severity]);
const SHORT_REST = [shift('2026-11-16', '12:00', '23:00'), shift('2026-11-17', '06:00', '14:00')];

describe('the generic roster checks', () => {
  it('blocks overlaps and dates outside the relationship or without an Arrangement', () => {
    expect(codes(check([shift('2026-11-16', '08:00', '16:00')], { end: day('2026-11-15') }))).toEqual([['relationship_not_active', 'block']]);
    expect(codes(check([shift('2026-11-16', '08:00', '16:00')], { withoutArrangement: [day('2026-11-16')] }))).toEqual([['no_arrangement', 'block']]);
  });

  it('checks rest and hours only against a Company Policy', () => {
    expect(codes(check(SHORT_REST))).toEqual([]);
    const parameters = { values: { 'worktime.rest_between_shifts_min': 11 * 3600, 'worktime.daily_hours_standard': 8 * 3600, 'worktime.daily_overtime_max': 2 * 3600 }, unresolved: [] };
    expect(codes(check(SHORT_REST, { parameters }))).toEqual([['daily_hours_over', 'warn'], ['rest_between_shifts_short', 'warn']]);
  });

  it('warns about an approved absence and says nothing about minors', () => {
    const absences = [{ date: day('2026-11-16'), wholeDay: true, from: null, to: null }];
    const constraints = [{ relationshipId: R, limit: 'minor' as const, from: day('2026-01-01'), to: null, maxDailySeconds: null }];
    expect(codes(check([shift('2026-11-16', '06:00', '23:00')], { absences, constraints }))).toEqual([['approved_absence', 'warn']]);
  });
});
