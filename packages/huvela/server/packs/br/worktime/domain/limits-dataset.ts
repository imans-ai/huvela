/**
 * The `br` Statutory Dataset `worktime.limits`: the legal values and limits of the `worktime.*`
 * Rule Parameters, as pure data, with a few defaults the law does not set and Huvela proposes
 * (marked `default`, never presented as law). `./parameters.ts` declares it with its hash.
 *
 * Sources: CF art. 7º, CLT arts. 58 to 75, Lei 605/1949 and the TST súmulas each value names, plus
 * EC 141/2026. Not legal advice.
 *
 * `bound` says how the law binds a value:
 * - `minimum`: no source may set less (premiums, rest minima); a Collective Agreement may go down
 *   to its own floor where the law allows (`collectiveMinimums`: the intrajornada break, CLT art. 611-A, III).
 * - `maximum`: no source may set more (overtime per day, tolerance, consecutive days).
 * - `fixed`: the law fixes it; another value needs a person (the night window, the reduced hour).
 * - `default`: the law sets nothing; Huvela's starting value, which any source replaces.
 *
 * EC 141/2026 (42 then 40 weekly hours, two weekly rest days) is kept under `pending`, undated
 * until the DOU text is confirmed (activation waits for legal validation); the
 * precedence functions never read it.
 */

/** One parameter's value in the dataset. A `type`, so that it is a JSON value. */
export type BrLimit = {
  readonly value: string | number | boolean;
  readonly bound: 'minimum' | 'maximum' | 'fixed' | 'default';
  readonly reference: string;
};

/** The content of one version: parameter name (without `worktime.`) to its value. */
export type BrWorktimeLimits = {
  readonly limits: { readonly [parameter: string]: BrLimit };
  /** The lower floor a Collective Agreement may set, where the law allows it. */
  readonly collectiveMinimums: { readonly [parameter: string]: string | number };
  readonly pending: readonly { readonly parameter: string; readonly value: number; readonly note: string }[];
};

export const BR_WORKTIME_LIMITS_KEY = 'worktime.limits';

/** Version `2026.1`: the rules in force on 2026-11-14 (CLT after Lei 13.467/2017, before EC 141 takes effect). */
export const BR_WORKTIME_LIMITS_2026: BrWorktimeLimits = {
  limits: {
    daily_hours_standard: { value: 28800, bound: 'maximum', reference: 'CF art. 7º, XIII; CLT art. 58' },
    weekly_hours_standard: { value: 158400, bound: 'maximum', reference: 'CF art. 7º, XIII; CLT art. 58' },
    daily_overtime_max: { value: 7200, bound: 'maximum', reference: 'CLT art. 59' },
    weekly_rest_days: { value: 1, bound: 'fixed', reference: 'CF art. 7º, XV; Lei 605/1949, art. 1º' },
    weekly_rest_min: { value: 86400, bound: 'minimum', reference: 'Lei 605/1949, art. 1º' },
    rest_between_shifts_min: { value: 39600, bound: 'minimum', reference: 'CLT art. 66' },
    consecutive_days_max: { value: 6, bound: 'maximum', reference: 'Lei 605/1949, art. 1º: one paid rest in each week' },
    tolerance_per_mark: { value: 300, bound: 'maximum', reference: 'CLT art. 58, §1º; Súmula 366 TST' },
    tolerance_per_day: { value: 600, bound: 'maximum', reference: 'CLT art. 58, §1º; Súmula 366 TST' },
    break_long_threshold: { value: 21600, bound: 'fixed', reference: 'CLT art. 71' },
    break_long_min: { value: 3600, bound: 'minimum', reference: 'CLT art. 71; art. 611-A, III' },
    break_short_threshold: { value: 14400, bound: 'fixed', reference: 'CLT art. 71, §1º' },
    break_short_min: { value: 900, bound: 'minimum', reference: 'CLT art. 71, §1º' },
    break_max: { value: 7200, bound: 'default', reference: 'CLT art. 71: two hours unless a written or collective agreement extends it' },
    break_suppressed_premium: { value: '0.5', bound: 'minimum', reference: 'CLT art. 71, §4º' },
    night_start: { value: 79200, bound: 'fixed', reference: 'CLT art. 73, §2º: 22:00' },
    night_end: { value: 18000, bound: 'fixed', reference: 'CLT art. 73, §2º: 05:00' },
    night_hour_length: { value: 3150, bound: 'fixed', reference: 'CLT art. 73, §1º: 52 minutes 30 seconds' },
    night_premium: { value: '0.2', bound: 'minimum', reference: 'CLT art. 73' },
    night_extension_applies: { value: true, bound: 'fixed', reference: 'Súmula 60, II TST' },
    overtime_premium_rest_day: { value: '1', bound: 'minimum', reference: 'Súmula 146 TST: rest-day work not compensated is paid double' },
    overtime_premium_holiday: { value: '1', bound: 'minimum', reference: 'Lei 605/1949, art. 9º; Súmula 146 TST' },
    overtime_authorisation_required: { value: false, bound: 'default', reference: 'Company policy; never blocks a punch' },
    hour_bank_credit_factor: { value: '1', bound: 'default', reference: 'One hour credited per overtime hour unless the agreement says otherwise' },
    hour_bank_daily_credit_max: { value: 7200, bound: 'maximum', reference: 'CLT art. 59: the two-hour daily limit still applies' },
    hour_bank_negative_max: { value: 0, bound: 'default', reference: 'Discounting a negative balance needs a legal basis' },
    roster_notice_days: { value: 7, bound: 'default', reference: 'Huvela default; the law sets no notice for a roster change' },
    statement_response_days: { value: 10, bound: 'default', reference: 'Huvela default; the law sets no response window for the statement' },
  },
  collectiveMinimums: {
    break_long_min: 1800,
  },
  pending: [
    { parameter: 'weekly_hours_standard', value: 151200, note: 'EC 141/2026: 42 hours two months after publication (date to confirm in the DOU)' },
    { parameter: 'weekly_hours_standard', value: 144000, note: 'EC 141/2026: 40 hours one year after the 42-hour stage (date to confirm in the DOU)' },
    { parameter: 'weekly_rest_days', value: 2, note: 'EC 141/2026: two paid weekly rest days two months after publication (date to confirm in the DOU)' },
  ],
};

export const BR_WORKTIME_LIMITS_SOURCES = [
  { title: 'Constituição Federal, art. 7º, XIII, XV e XVI', url: 'https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm' },
  { title: 'CLT (Decreto-Lei nº 5.452/1943), arts. 58, 59, 66, 71, 73 e 611-A', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm' },
  { title: 'Lei nº 605/1949', url: 'https://www.planalto.gov.br/ccivil_03/leis/l0605.htm' },
  { title: 'TST, Súmulas 60, 146 e 366', url: 'https://www.tst.jus.br/web/guest/livro-de-sumulas-orientacoes-jurisprudenciais-e-precedentes-normativos' },
  { title: 'Emenda Constitucional nº 141/2026 (pending, undated)', url: 'https://www.planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc141.htm' },
] as const;
