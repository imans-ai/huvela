/**
 * What Brazilian law says about a published roster: the `br` implementation of `validateRoster`,
 * pure. The thresholds come from the member's resolved `worktime.*` parameters, else from the
 * statutory values here.
 *
 * Sources: the articles named below; CLT arts. 404 and 413 for minors are pending specialist
 * validation. Not legal advice.
 *
 * - Blocks: overlapping shifts, a shift outside the relationship or without an Arrangement; night
 *   work by a minor (CLT art. 404, a statutory prohibition: never overridden).
 * - Hard block a publisher may override with a reason: a minor beyond the standard day (CLT art.
 *   413 allows it only by compensation agreement or force majeure).
 * - Warnings: rest between shifts under eleven hours (CLT art. 66), no weekly rest of 24 hours (Lei
 *   605/1949), a seventh consecutive day, planned hours over the weekly standard (CF art. 7º, XIII)
 *   or over the standard day plus two hours of overtime (CLT art. 59) unless a shift of up to
 *   twelve hours is followed by thirty-six of rest (CLT art. 59-A), an approved absence, and a
 *   reason-free restriction.
 */
import {
  type MemberCheck, type RosterCheck, type RosterFinding, type RosterPolicy, evaluateRoster, parameterNumber,
} from '../../../areas/worktime/ports';

const HOUR = 3600;

/** The parameters the check reads when they resolve. */
export const BR_ROSTER_PARAMETERS = [
  'worktime.rest_between_shifts_min',
  'worktime.weekly_rest_min',
  'worktime.consecutive_days_max',
  'worktime.weekly_hours_standard',
  'worktime.daily_hours_standard',
  'worktime.daily_overtime_max',
] as const;

/** The policy for one member: the law's values unless the member's parameters resolved others. */
export function brRosterPolicy(member: MemberCheck): RosterPolicy {
  const p = member.parameters;
  const daily = parameterNumber(p, 'worktime.daily_hours_standard', null) ?? 8 * HOUR;
  const overtime = parameterNumber(p, 'worktime.daily_overtime_max', null) ?? 2 * HOUR;
  return {
    restBetweenShiftsMin: parameterNumber(p, 'worktime.rest_between_shifts_min', 11 * HOUR),
    weeklyRestMin: parameterNumber(p, 'worktime.weekly_rest_min', 24 * HOUR),
    consecutiveDaysMax: parameterNumber(p, 'worktime.consecutive_days_max', 6),
    weeklyMax: parameterNumber(p, 'worktime.weekly_hours_standard', 44 * HOUR),
    dailyMax: daily + overtime,
    compensatedShift: { maxSeconds: 12 * HOUR, restAfterSeconds: 36 * HOUR },
    // CLT art. 73, §2º: 22:00 to 05:00 (fixed).
    night: { startSecond: 22 * HOUR, endSecond: 5 * HOUR },
    dailyStandard: daily,
    rules: {
      overlapping_shifts: { severity: 'block' },
      relationship_not_active: { severity: 'block' },
      no_arrangement: { severity: 'block' },
      minor_night_work: { severity: 'block' },
      minor_overtime: { severity: 'block', overridable: true },
      rest_between_shifts_short: { severity: 'warn' },
      weekly_rest_missing: { severity: 'warn' },
      consecutive_days: { severity: 'warn' },
      weekly_hours_over: { severity: 'warn' },
      daily_hours_over: { severity: 'warn' },
      approved_absence: { severity: 'warn' },
      restriction_conflict: { severity: 'warn' },
    },
  };
}

export function validateRoster(check: RosterCheck): readonly RosterFinding[] {
  return evaluateRoster(check, brRosterPolicy);
}
