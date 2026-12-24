/**
 * The `generic` Country Pack's checks of a roster publication, pure. It knows no law: it blocks
 * only what no roster can mean (overlapping shifts, a shift outside the relationship or without an
 * Arrangement), warns about approved absences and reason-free restrictions, and checks rest, weekly
 * rest, consecutive days and hours only against the values a Company Policy sets. Nothing about
 * minors.
 */
import {
  type MemberCheck, type RosterCheck, type RosterFinding, type RosterPolicy, evaluateRoster, parameterNumber,
} from '../../../areas/worktime/ports';

export const GENERIC_ROSTER_PARAMETERS = [
  'worktime.rest_between_shifts_min',
  'worktime.weekly_rest_min',
  'worktime.consecutive_days_max',
  'worktime.weekly_hours_standard',
  'worktime.daily_hours_standard',
  'worktime.daily_overtime_max',
  'worktime.night_start',
  'worktime.night_end',
] as const;

/** The policy for one member: only the thresholds its Company Policy resolved. */
export function genericRosterPolicy(member: MemberCheck): RosterPolicy {
  const p = member.parameters;
  const daily = parameterNumber(p, 'worktime.daily_hours_standard', null);
  const overtime = parameterNumber(p, 'worktime.daily_overtime_max', null);
  const nightStart = parameterNumber(p, 'worktime.night_start', null);
  const nightEnd = parameterNumber(p, 'worktime.night_end', null);
  return {
    restBetweenShiftsMin: parameterNumber(p, 'worktime.rest_between_shifts_min', null),
    weeklyRestMin: parameterNumber(p, 'worktime.weekly_rest_min', null),
    consecutiveDaysMax: parameterNumber(p, 'worktime.consecutive_days_max', null),
    weeklyMax: parameterNumber(p, 'worktime.weekly_hours_standard', null),
    dailyMax: daily !== null && overtime !== null ? daily + overtime : null,
    compensatedShift: null,
    night: nightStart !== null && nightEnd !== null ? { startSecond: nightStart, endSecond: nightEnd } : null,
    dailyStandard: daily,
    rules: {
      overlapping_shifts: { severity: 'block' },
      relationship_not_active: { severity: 'block' },
      no_arrangement: { severity: 'block' },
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

export function validateGenericRoster(check: RosterCheck): readonly RosterFinding[] {
  return evaluateRoster(check, genericRosterPolicy);
}
