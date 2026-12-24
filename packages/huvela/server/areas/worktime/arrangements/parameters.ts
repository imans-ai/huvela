/**
 * The `worktime.*` Rule Parameter catalogue: a closed list of scalar parameters, declared by the
 * `worktime` area and registered from its `arrangements` group at boot; payroll reads the same
 * parameters and declares none of them again. Packs implement each one (the Brazil pack with its
 * Statutory Dataset and a precedence function per parameter; the `generic` pack from customer
 * sources only).
 *
 * Durations are whole seconds; a time of day (the night window) is seconds from midnight. A clause
 * the catalogue cannot express (a third daily band, a compound by hour of the day) is
 * `needs_review`; a `bands` type is added to the kernel only when real agreements need it.
 */
import { type RuleParameter, type RuleUnit, type RuleValueType, defineRuleParameter } from '../../../kernel/rules';

const LABEL = 'huvela.worktime.arrangements.parameters';

function parameter(name: string, type: RuleValueType, unit: RuleUnit): RuleParameter {
  return defineRuleParameter({ key: `worktime.${name}`, type, unit, labelKey: `${LABEL}.${name}` });
}

// Limits
export const dailyHoursStandard = parameter('daily_hours_standard', 'duration', 'second');
export const weeklyHoursStandard = parameter('weekly_hours_standard', 'duration', 'second');
export const dailyOvertimeMax = parameter('daily_overtime_max', 'duration', 'second');
export const weeklyRestDays = parameter('weekly_rest_days', 'integer', 'count');
export const weeklyRestMin = parameter('weekly_rest_min', 'duration', 'second');
export const restBetweenShiftsMin = parameter('rest_between_shifts_min', 'duration', 'second');
export const consecutiveDaysMax = parameter('consecutive_days_max', 'integer', 'day');

// Tolerance
export const tolerancePerMark = parameter('tolerance_per_mark', 'duration', 'second');
export const tolerancePerDay = parameter('tolerance_per_day', 'duration', 'second');

// Breaks
export const breakLongThreshold = parameter('break_long_threshold', 'duration', 'second');
export const breakLongMin = parameter('break_long_min', 'duration', 'second');
export const breakShortThreshold = parameter('break_short_threshold', 'duration', 'second');
export const breakShortMin = parameter('break_short_min', 'duration', 'second');
export const breakMax = parameter('break_max', 'duration', 'second');
export const breakSuppressedPremium = parameter('break_suppressed_premium', 'rate', 'fraction');

// Night
export const nightStart = parameter('night_start', 'duration', 'second');
export const nightEnd = parameter('night_end', 'duration', 'second');
export const nightHourLength = parameter('night_hour_length', 'duration', 'second');
export const nightPremium = parameter('night_premium', 'rate', 'fraction');
export const nightExtensionApplies = parameter('night_extension_applies', 'boolean', 'none');

// Overtime

/**
 * The overtime premium of the first band: the fraction added to the normal hourly pay for an
 * overtime hour (0.5 is 50%). Formerly `time.overtime_premium`, declared by the `rules` kernel as
 * an example until this catalogue.
 */
export const overtimePremium = parameter('overtime_premium', 'rate', 'fraction');
export const overtimeBand2After = parameter('overtime_band_2_after', 'duration', 'second');
export const overtimePremiumBand2 = parameter('overtime_premium_band_2', 'rate', 'fraction');
export const overtimePremiumRestDay = parameter('overtime_premium_rest_day', 'rate', 'fraction');
export const overtimePremiumHoliday = parameter('overtime_premium_holiday', 'rate', 'fraction');
export const overtimeAuthorisationRequired = parameter('overtime_authorisation_required', 'boolean', 'none');

// Hour bank

/**
 * The hour-bank compensation window: how many months an hour credited to the bank may wait before
 * it is compensated or paid as overtime (0 is no hour bank). Formerly `time.hour_bank_window`.
 */
export const hourBankWindow = parameter('hour_bank_window', 'integer', 'month');
export const hourBankCreditFactor = parameter('hour_bank_credit_factor', 'rate', 'fraction');
export const hourBankDailyCreditMax = parameter('hour_bank_daily_credit_max', 'duration', 'second');
export const hourBankBalanceMax = parameter('hour_bank_balance_max', 'duration', 'second');
export const hourBankNegativeMax = parameter('hour_bank_negative_max', 'duration', 'second');

// Standby
export const standbyRate = parameter('standby_rate', 'rate', 'fraction');
export const onPremisesStandbyRate = parameter('on_premises_standby_rate', 'rate', 'fraction');

// Process
export const rosterNoticeDays = parameter('roster_notice_days', 'integer', 'day');
export const statementResponseDays = parameter('statement_response_days', 'integer', 'day');

/** Every Rule Parameter `worktime` declares, registered once at boot. */
export const worktimeParameters = [
  dailyHoursStandard,
  weeklyHoursStandard,
  dailyOvertimeMax,
  weeklyRestDays,
  weeklyRestMin,
  restBetweenShiftsMin,
  consecutiveDaysMax,
  tolerancePerMark,
  tolerancePerDay,
  breakLongThreshold,
  breakLongMin,
  breakShortThreshold,
  breakShortMin,
  breakMax,
  breakSuppressedPremium,
  nightStart,
  nightEnd,
  nightHourLength,
  nightPremium,
  nightExtensionApplies,
  overtimePremium,
  overtimeBand2After,
  overtimePremiumBand2,
  overtimePremiumRestDay,
  overtimePremiumHoliday,
  overtimeAuthorisationRequired,
  hourBankWindow,
  hourBankCreditFactor,
  hourBankDailyCreditMax,
  hourBankBalanceMax,
  hourBankNegativeMax,
  standbyRate,
  onPremisesStandbyRate,
  rosterNoticeDays,
  statementResponseDays,
] as const;

/** Looks a parameter of the catalogue up by key. */
export const worktimeParameter = (key: string): RuleParameter | undefined => worktimeParameters.find(item => item.key === key);
