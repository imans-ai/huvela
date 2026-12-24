/**
 * Golden cases of the Brazilian classification, as data: each names the rule it follows, the day in
 * local wall time (zone `America/Sao_Paulo`), the parameters in force (the dataset
 * `worktime.limits`, version 2026.1) and what the day must produce (quantities of the
 * classification; findings of the core and the pack together). `./classification.test.ts` runs each
 * through the core's stages and the pack's classification (`classifyOperationalDay`); nothing here
 * is executed by production code. Seconds throughout. Not legal advice: the cases marked
 * `pendingValidation` follow a reading that needs specialist validation.
 */

/** A worked interval or an expected segment in local wall time; `day: 1` is the next calendar day. */
export interface WallInterval {
  readonly from: string;
  readonly to: string;
  readonly toDay?: 1;
}

export interface ClassificationCase {
  readonly id: string;
  /** The section and rule followed. */
  readonly cites: string;
  readonly description: string;
  readonly date: string;
  readonly zone: 'America/Sao_Paulo';
  readonly expected: {
    readonly kind: 'work' | 'rest' | 'holiday';
    readonly work: readonly WallInterval[];
    readonly unpaidBreaks: readonly WallInterval[];
    readonly remainingSeconds: number;
  };
  /** Worked intervals from the paired marks, in local wall time. */
  readonly worked: readonly WallInterval[];
  /** The end of the previous day's work, for the rest between shifts. */
  readonly previousWorkEnd?: { readonly date: string; readonly time: string };
  readonly parameters?: Readonly<Record<string, number | string | boolean>>;
  readonly expect: {
    readonly toleranceApplied?: boolean;
    readonly quantities: Readonly<Record<string, number>>;
    readonly findings: readonly string[];
  };
  readonly pendingValidation?: string;
}

/** The parameters of the dataset `worktime.limits` 2026.1 the cases read unless they say otherwise. */
export const DEFAULT_PARAMETERS: Readonly<Record<string, number | string | boolean>> = {
  'worktime.daily_hours_standard': 28800,
  'worktime.weekly_hours_standard': 158400,
  'worktime.daily_overtime_max': 7200,
  'worktime.weekly_rest_min': 86400,
  'worktime.rest_between_shifts_min': 39600,
  'worktime.consecutive_days_max': 6,
  'worktime.tolerance_per_mark': 300,
  'worktime.tolerance_per_day': 600,
  'worktime.break_long_threshold': 21600,
  'worktime.break_long_min': 3600,
  'worktime.break_short_threshold': 14400,
  'worktime.break_short_min': 900,
  'worktime.night_start': 79200,
  'worktime.night_end': 18000,
  'worktime.night_hour_length': 3150,
  'worktime.night_extension_applies': true,
};

const OFFICE = {
  kind: 'work' as const,
  work: [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '17:00' }],
  unpaidBreaks: [{ from: '12:00', to: '13:00' }],
  remainingSeconds: 28800,
};

export const CLASSIFICATION_CASES: readonly ClassificationCase[] = [
  {
    id: 'tolerance-applies',
    cites: 'CLT art. 58 §1º, Súmula 366 TST (the example "08:04–17:04 com uma hora de intervalo")',
    description: 'Each residual at most five minutes and eight in the day: neither discounted nor paid.',
    date: '2026-11-10',
    zone: 'America/Sao_Paulo',
    expected: OFFICE,
    worked: [{ from: '08:04', to: '12:00' }, { from: '13:00', to: '17:04' }],
    expect: { toleranceApplied: true, quantities: { regular: 28800, worked: 28800, expected: 28800 }, findings: ['within_tolerance'] },
  },
  {
    id: 'tolerance-exceeded',
    cites: 'CLT art. 58 §1º (the example "08:04–12:00 e 13:00–17:06"): past one limit the whole difference counts',
    description: 'The exit residual of six minutes passes the per-mark limit: 8h02 worked, two minutes of overtime, the late entry kept.',
    date: '2026-11-10',
    zone: 'America/Sao_Paulo',
    expected: OFFICE,
    worked: [{ from: '08:04', to: '12:00' }, { from: '13:00', to: '17:06' }],
    expect: { toleranceApplied: false, quantities: { regular: 28800, overtime_band_1: 120, worked: 28920, late: 240 }, findings: ['late'] },
  },
  {
    id: 'night-reduced-hour',
    cites: 'CLT art. 73: 420 real night minutes are 480 legal minutes (factor 8/7)',
    description: 'Seven real hours between 22:00 and 05:00: seven hours of night clock and one hour of converted extra. Seven hours without a break also owe the hour of art. 71.',
    date: '2026-11-10',
    zone: 'America/Sao_Paulo',
    expected: { kind: 'work', work: [{ from: '22:00', to: '05:00', toDay: 1 }], unpaidBreaks: [], remainingSeconds: 25200 },
    worked: [{ from: '22:00', to: '05:00', toDay: 1 }],
    expect: { quantities: { regular: 25200, night_clock: 25200, night_converted_extra: 3600, break_suppressed: 3600 }, findings: ['no_break'] },
  },
  {
    id: 'night-extension',
    cites: 'Súmula 60 II TST: the whole night worked and prolonged past 05:00',
    description: 'Marks 22:00 and 06:00 on a 22:00–05:00 shift: the hour after 05:00 is night by extension and overtime.',
    date: '2026-11-10',
    zone: 'America/Sao_Paulo',
    expected: { kind: 'work', work: [{ from: '22:00', to: '05:00', toDay: 1 }], unpaidBreaks: [], remainingSeconds: 25200 },
    worked: [{ from: '22:00', to: '06:00', toDay: 1 }],
    expect: { quantities: { regular: 25200, overtime_band_1: 3600, night_clock: 28800, night_converted_extra: 4114, break_suppressed: 3600 }, findings: ['no_break'] },
    pendingValidation: 'Whether the eighth legal hour of a seven-hour night shift is overtime (not safe to conclude from CLT art. 73); here the partition counts real seconds against the real contractual time and the reduced hour is an overlay.',
  },
  {
    id: 'short-break',
    cites: 'CLT art. 71 and §4º (the example "08:00–12:00 e 12:30–17:00")',
    description: 'Eight and a half hours with a thirty-minute break: thirty minutes suppressed, paid as an indemnity by payroll.',
    date: '2026-11-10',
    zone: 'America/Sao_Paulo',
    expected: OFFICE,
    worked: [{ from: '08:00', to: '12:00' }, { from: '12:30', to: '17:00' }],
    expect: { quantities: { regular: 28800, overtime_band_1: 1800, break_taken: 1800, break_suppressed: 1800 }, findings: ['short_break', 'unplanned_work'] },
  },
  {
    id: 'rest-between-shifts',
    cites: 'CLT art. 66 (the example "Encerrando 22:00 e reiniciando 08:00")',
    description: 'Work ended at 22:00 and starts again at 08:00: ten hours of rest, one hour short.',
    date: '2026-11-10',
    zone: 'America/Sao_Paulo',
    expected: OFFICE,
    worked: [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '17:00' }],
    previousWorkEnd: { date: '2026-11-09', time: '22:00' },
    expect: { quantities: { regular: 28800 }, findings: ['rest_between_shifts_short'] },
  },
  {
    id: 'rest-day-work',
    cites: 'Lei 605/1949 and Súmula 146 TST: rest-day work not compensated is paid double',
    description: 'Four hours on the weekly rest day: all rest-day overtime.',
    date: '2026-11-15',
    zone: 'America/Sao_Paulo',
    expected: { kind: 'rest', work: [], unpaidBreaks: [], remainingSeconds: 0 },
    worked: [{ from: '08:00', to: '12:00' }],
    expect: { quantities: { overtime_rest_day: 14400 }, findings: ['work_on_rest_day'] },
  },
  {
    id: 'daily-overtime-limit',
    cites: 'CLT art. 59: at most two extra hours a day',
    description: 'Eleven hours on an eight-hour day: three hours of overtime, over the daily limit.',
    date: '2026-11-10',
    zone: 'America/Sao_Paulo',
    expected: OFFICE,
    worked: [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '20:00' }],
    expect: { quantities: { regular: 28800, overtime_band_1: 10800 }, findings: ['over_daily_limit'] },
  },
  {
    id: 'second-band',
    cites: 'CCT bands such as 50% then 100%: overtime_band_2_after',
    description: 'With a second band after two hours of overtime, the third hour is in band 2.',
    date: '2026-11-10',
    zone: 'America/Sao_Paulo',
    expected: OFFICE,
    worked: [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '20:00' }],
    parameters: { 'worktime.overtime_band_2_after': 7200 },
    expect: { quantities: { regular: 28800, overtime_band_1: 7200, overtime_band_2: 3600 }, findings: ['over_daily_limit'] },
  },
];
