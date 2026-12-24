/**
 * The Brazilian checks of a roster publication, each as the block or warning the pack makes it.
 * Sources: CLT arts. 59, 59-A, 66 and 73, CF art. 7º and Lei 605/1949; CLT arts. 404
 * and 413 for minors (pending specialist validation).
 */
import { describe, expect, it } from 'vitest';
import { type CheckedShift, type MemberCheck, type RosterCheck, type RosterConstraint, type ShiftTemplateContent, shiftSegments } from '../../../server/areas/worktime/ports';
import type { Id } from '../../../server/kernel/ids';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../server/kernel/time';
import { validateRoster } from '../../../server/packs/br/worktime/roster-rules';

const ZONE = TimeZone.parse('America/Manaus');
const R = 'relationship-1' as Id;
const day = (text: string) => LocalDate.parse(text);
const wall = (time: string, next = false) => ({ day: (next ? 1 : 0) as 0 | 1, time: LocalTime.parse(time) });

/** A template from `from` to `to` (the next day when `to` is earlier), with no break. */
function template(from: string, to: string): ShiftTemplateContent {
  const crosses = LocalTime.parse(to) <= LocalTime.parse(from);
  return {
    segments: [{ kind: 'work', from: wall(from), to: wall(to, crosses) }],
    attribution: 'start_date',
    punchWindow: { leadSeconds: 0, lagSeconds: 0 },
    holidayTreatment: 'off',
  };
}

function shift(date: string, from = '06:00', to = '14:00', kind: CheckedShift['kind'] = 'work'): CheckedShift {
  const content = template(from, to);
  const segments = shiftSegments(content, day(date), ZONE);
  const seconds = segments.reduce((sum, segment) => sum + (Instant.toEpochMilliseconds(segment.to) - Instant.toEpochMilliseconds(segment.from)) / 1000, 0);
  return { relationshipId: R, date: day(date), kind, segments: kind === 'standby' ? segments.map(segment => ({ ...segment, kind: 'standby' as const })) : segments, workSeconds: kind === 'standby' ? 0 : seconds };
}

function member(over: Partial<MemberCheck> = {}): MemberCheck {
  return {
    relationshipId: R,
    zone: ZONE,
    start: day('2024-01-02'),
    end: null,
    withoutArrangement: [],
    absences: [],
    constraints: [],
    before: [],
    contract: { weeklySeconds: 44 * 3600, subtype: null },
    parameters: { values: {}, unresolved: [] },
    ...over,
  };
}

/** A week from Monday 2026-11-16 to Sunday 2026-11-22. */
function check(shifts: readonly CheckedShift[], over: Partial<MemberCheck> = {}, from = '2026-11-16', to = '2026-11-22'): RosterCheck {
  return { from: day(from), to: day(to), weekStartsOn: 1, shifts, members: [member(over)] };
}

const findings = (input: RosterCheck) => validateRoster(input).map(item => [item.code, item.severity, item.date] as const);
const codes = (input: RosterCheck) => validateRoster(input).map(item => item.code);

/** Monday to Friday 06:00 to 14:00, Saturday and Sunday off: a lawful week. */
const LAWFUL = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'].map(date => shift(date));

describe('a lawful roster', () => {
  it('has no finding', () => {
    expect(findings(check(LAWFUL))).toEqual([]);
  });
});

describe('blocks', () => {
  it('blocks overlapping shifts of one relationship (a night shift running into the next morning\'s shift)', () => {
    const input = check([shift('2026-11-16', '22:00', '06:00'), shift('2026-11-17', '05:00', '13:00')]);
    expect(validateRoster(input).find(item => item.code === 'overlapping_shifts')).toMatchObject({ severity: 'block', overridable: false, date: '2026-11-17', params: { other: '2026-11-16' } });
  });

  it('blocks a shift after the relationship ended or before it starts', () => {
    expect(findings(check(LAWFUL, { end: day('2026-11-18') }))).toEqual([
      ['relationship_not_active', 'block', '2026-11-19'],
      ['relationship_not_active', 'block', '2026-11-20'],
    ]);
    expect(codes(check(LAWFUL, { start: day('2026-11-17') }))).toEqual(['relationship_not_active']);
  });

  it('blocks a shift on a date without a Working-time Arrangement', () => {
    expect(findings(check(LAWFUL, { withoutArrangement: [day('2026-11-20')] }))).toEqual([['no_arrangement', 'block', '2026-11-20']]);
  });

  it('blocks night work by a minor and never lets it be overridden (CLT art. 404)', () => {
    const minor: RosterConstraint = { relationshipId: R, limit: 'minor', from: day('2026-01-01'), to: null, maxDailySeconds: null };
    const found = validateRoster(check([shift('2026-11-16', '18:00', '23:00')], { constraints: [minor] }));
    expect(found).toEqual([expect.objectContaining({ code: 'minor_night_work', severity: 'block', overridable: false, params: { nightSeconds: 3600 } })]);
  });

  it('makes a minor beyond the standard day a hard block a publisher may override (CLT art. 413)', () => {
    const minor: RosterConstraint = { relationshipId: R, limit: 'minor', from: day('2026-01-01'), to: null, maxDailySeconds: null };
    const found = validateRoster(check([shift('2026-11-16', '06:00', '15:00')], { constraints: [minor] }));
    expect(found).toEqual([expect.objectContaining({ code: 'minor_overtime', severity: 'block', overridable: true })]);
  });
});

describe('warnings', () => {
  it('warns about rest between shifts under eleven hours, counting the week before the roster (CLT art. 66)', () => {
    const input = check([shift('2026-11-16', '14:00', '22:00'), shift('2026-11-17', '06:00', '14:00')]);
    expect(validateRoster(input).find(item => item.code === 'rest_between_shifts_short')).toMatchObject({ severity: 'warn', date: '2026-11-17', params: { restSeconds: 8 * 3600, minSeconds: 11 * 3600 } });
    const before = [{ date: day('2026-11-15'), from: Instant.parse('2026-11-15T22:00:00-04:00'), to: Instant.parse('2026-11-16T02:00:00-04:00') }];
    expect(codes(check([shift('2026-11-16', '06:00', '14:00')], { before }, '2026-11-16', '2026-11-16'))).toEqual(['rest_between_shifts_short']);
  });

  it('warns about a week without 24 hours of rest (Lei 605/1949)', () => {
    // Every day from 06:00 to 14:00 and the Sunday from 06:00: no 24 hours in a row.
    const week = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'].map(date => shift(date, '06:00', '12:00'));
    const found = validateRoster(check(week));
    expect(found.find(item => item.code === 'weekly_rest_missing')).toMatchObject({ severity: 'warn', date: '2026-11-16' });
    expect(codes(check(LAWFUL))).not.toContain('weekly_rest_missing');
  });

  it('warns on the seventh consecutive day, counting the days before the roster', () => {
    const before = ['2026-11-13', '2026-11-14', '2026-11-15'].map(date => ({ date: day(date), from: Instant.parse(`${date}T06:00:00-04:00`), to: Instant.parse(`${date}T12:00:00-04:00`) }));
    const input = check(['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19'].map(date => shift(date, '06:00', '12:00')), { before }, '2026-11-16', '2026-11-19');
    expect(findings(input)).toEqual([['consecutive_days', 'warn', '2026-11-19']]);
    expect(validateRoster(input)[0]!.params).toEqual({ days: 7, maxDays: 6 });
  });

  it('warns about planned hours over the week, and over the standard day plus two hours unless 36 hours of rest follow', () => {
    const long = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'].map(date => shift(date, '06:00', '15:00'));
    expect(codes(check(long))).toEqual(['weekly_hours_over']);
    // Monday and Tuesday are followed by thirteen hours of rest; Wednesday by the rest of the week.
    expect(findings(check(['2026-11-16', '2026-11-17', '2026-11-18'].map(date => shift(date, '06:00', '17:00'))))).toEqual([
      ['daily_hours_over', 'warn', '2026-11-16'],
      ['daily_hours_over', 'warn', '2026-11-17'],
    ]);
  });

  it('does not warn about twelve-hour shifts each followed by thirty-six hours of rest (CLT art. 59-A)', () => {
    const twelve = ['2026-11-16', '2026-11-18', '2026-11-20'].map(date => shift(date, '07:00', '19:00'));
    expect(codes(check(twelve, {}, '2026-11-16', '2026-11-21'))).toEqual([]);
  });

  it('warns about a shift on a day of approved absence, whole or in part', () => {
    const absences = [
      { date: day('2026-11-17'), wholeDay: true, from: null, to: null },
      { date: day('2026-11-18'), wholeDay: false, from: Instant.parse('2026-11-18T10:00:00-04:00'), to: Instant.parse('2026-11-18T12:00:00-04:00') },
      { date: day('2026-11-19'), wholeDay: false, from: Instant.parse('2026-11-19T15:00:00-04:00'), to: Instant.parse('2026-11-19T17:00:00-04:00') },
    ];
    expect(findings(check(LAWFUL, { absences }))).toEqual([
      ['approved_absence', 'warn', '2026-11-17'],
      ['approved_absence', 'warn', '2026-11-18'],
    ]);
  });

  it('warns about a reason-free restriction without saying why', () => {
    const constraints: RosterConstraint[] = [
      { relationshipId: R, limit: 'night_work', from: day('2026-11-01'), to: day('2026-12-01'), maxDailySeconds: null },
      { relationshipId: R, limit: 'standby', from: day('2026-11-01'), to: null, maxDailySeconds: null },
    ];
    const found = validateRoster(check([shift('2026-11-16', '22:00', '05:00'), shift('2026-11-18', '08:00', '12:00', 'standby'), shift('2026-11-20')], { constraints }));
    expect(found.map(item => [item.code, item.severity, item.date, item.params])).toEqual([
      ['restriction_conflict', 'warn', '2026-11-16', { limit: 'night_work' }],
      ['restriction_conflict', 'warn', '2026-11-18', { limit: 'standby' }],
    ]);
  });

  it('reads a resolved parameter before the statutory value (a stricter Company Policy)', () => {
    const parameters = { values: { 'worktime.rest_between_shifts_min': 14 * 3600 }, unresolved: [] };
    const input = check([shift('2026-11-16', '08:00', '20:00'), shift('2026-11-17', '08:00', '16:00')], { parameters });
    expect(validateRoster(input).find(item => item.code === 'rest_between_shifts_short')).toMatchObject({ params: { restSeconds: 12 * 3600, minSeconds: 14 * 3600 } });
  });
});
