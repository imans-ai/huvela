/**
 * The content of the `br` pack's two vacation Statutory Datasets: every number the Brazilian
 * vacation rules use, with the article it comes from. Pack code never writes one of these numbers
 * as a constant: it reads them from the dataset in force on the date of the fact.
 *
 * Source: the CLT articles each value names. Not legal advice; the points a
 * specialist must confirm are in `./needs-validation.ts`.
 *
 * This file imports nothing at run time, so that the hash of each version can be computed from it
 * alone.
 */

/** A legal reference shown next to every figure read from the dataset. */
export type Reference = string;

/** One band of art. 130: up to `maxUnjustified` unjustified absences in the period give `days`. */
export type UnjustifiedBand = {
  readonly maxUnjustified: number;
  readonly days: number;
};

/** `time-off.clt-vacation`: the CLT vacation regime, its checks and its limits. A `type`, so that it is a JSON value. */
export type BrCltVacationRules = {
  readonly acquisition: { readonly months: number; readonly reference: Reference };
  readonly concession: { readonly months: number; readonly reference: Reference };
  /** Days for each band; more unjustified absences than the last band give no vacation for the period. */
  readonly bands: { readonly rows: readonly UnjustifiedBand[]; readonly reference: Reference };
  readonly loss: {
    /** Paid leave longer than this many days in the period ends the right (art. 133, II). */
    readonly paidLeaveDays: number;
    /** A paid stoppage of the company longer than this many days (art. 133, III). */
    readonly paidStoppageDays: number;
    /** Accident or sickness benefit for more than this many months, even if discontinuous (art. 133, IV). */
    readonly benefitMonths: number;
    /** Leaving and not being rehired within this many days (art. 133, I). */
    readonly rehireDays: number;
    /** The first days of a sickness the employer pays: benefit days are counted after them (Lei 8.213/1991, art. 60, §3º). */
    readonly employerPaidSickDays: number;
    readonly reference: Reference;
  };
  readonly split: {
    readonly maxPeriods: number;
    readonly minLongest: number;
    readonly minOthers: number;
    readonly reference: Reference;
  };
  /** A period may not start in the `daysBefore` days before a holiday or the weekly rest day. */
  readonly startRestriction: { readonly daysBefore: number; readonly reference: Reference };
  readonly notice: { readonly days: number; readonly reference: Reference };
  readonly payment: { readonly daysBefore: number; readonly reference: Reference };
  readonly cashOut: {
    /** The share of the period's days that may be sold, as a fraction. */
    readonly numerator: number;
    readonly denominator: number;
    /** The request is due this many days before the end of the acquisition period. */
    readonly requestDaysBeforeEnd: number;
    readonly reference: Reference;
  };
  /** A month of the period counts for proportional vacation when it has more than this many days. */
  readonly proportional: { readonly monthFractionDaysAbove: number; readonly reference: Reference };
  readonly forCause: { readonly keepsProportional: boolean; readonly reference: Reference };
  readonly lateConcession: { readonly reference: Reference };
  readonly student: { readonly underAge: number; readonly reference: Reference };
  readonly thirteenthAdvance: { readonly electionMonth: number; readonly reference: Reference };
  readonly collective: {
    readonly maxPeriodsPerYear: number;
    readonly minDays: number;
    readonly noticeDays: number;
    readonly reference: Reference;
  };
  /** Worker Categories (eSocial Tabela 01 codes) the regime treats apart. */
  readonly categories: {
    readonly apprentice: readonly string[];
    /** Domestic and intermittent workers: their own regimes, not supported. */
    readonly unsupported: readonly string[];
    readonly reference: Reference;
  };
};

/** `time-off.intern-recess`: the intern's recess (Lei 11.788/2008, art. 13), not CLT vacation. */
export type BrInternRecessRules = {
  readonly days: number;
  readonly afterMonths: number;
  readonly proportional: boolean;
  readonly monthFractionDaysAbove: number;
  readonly reference: Reference;
};

export const BR_CLT_VACATION_2017: BrCltVacationRules = {
  acquisition: { months: 12, reference: 'CLT art. 130, caput' },
  concession: { months: 12, reference: 'CLT art. 134, caput' },
  bands: {
    rows: [
      { maxUnjustified: 5, days: 30 },
      { maxUnjustified: 14, days: 24 },
      { maxUnjustified: 23, days: 18 },
      { maxUnjustified: 32, days: 12 },
    ],
    reference: 'CLT art. 130, I a IV, e §1º',
  },
  loss: {
    paidLeaveDays: 30,
    paidStoppageDays: 30,
    benefitMonths: 6,
    rehireDays: 60,
    employerPaidSickDays: 15,
    reference: 'CLT art. 133, I a IV, e §2º; Lei 8.213/1991, art. 60, §3º',
  },
  split: { maxPeriods: 3, minLongest: 14, minOthers: 5, reference: 'CLT art. 134, §1º (Lei 13.467/2017)' },
  startRestriction: { daysBefore: 2, reference: 'CLT art. 134, §3º (Lei 13.467/2017)' },
  notice: { days: 30, reference: 'CLT art. 135, caput' },
  payment: { daysBefore: 2, reference: 'CLT art. 145, caput' },
  cashOut: { numerator: 1, denominator: 3, requestDaysBeforeEnd: 15, reference: 'CLT art. 143, caput e §1º' },
  proportional: { monthFractionDaysAbove: 14, reference: 'CLT art. 146, parágrafo único, e art. 147' },
  forCause: { keepsProportional: false, reference: 'CLT art. 146, parágrafo único' },
  lateConcession: { reference: 'CLT art. 137, caput' },
  student: { underAge: 18, reference: 'CLT art. 136, §2º' },
  thirteenthAdvance: { electionMonth: 1, reference: 'Lei 4.749/1965, art. 2º, §2º' },
  collective: { maxPeriodsPerYear: 2, minDays: 10, noticeDays: 15, reference: 'CLT arts. 139 a 141' },
  categories: { apprentice: ['103'], unsupported: ['104', '111'], reference: 'eSocial Tabela 01; LC 150/2015; CLT art. 452-A' },
};

export const BR_INTERN_RECESS_2008: BrInternRecessRules = {
  days: 30,
  afterMonths: 12,
  proportional: true,
  monthFractionDaysAbove: 14,
  reference: 'Lei 11.788/2008, art. 13, caput e §2º',
};
