/**
 * Ports declared by operation group `programming` of the `time-off` area (ADR 0034). Re-exported by
 * the area's `ports.ts`, the file Country Packs import.
 *
 * - `vacationRulesPort` (`time-off.vacation`, statutory): what a Country Pack answers about placing
 *   statutory vacation, for the regimes it implements on `time-off.regimes` (the entitlements
 *   group's port). `review` runs every check of a programming at its fixed level (`error`,
 *   `exception`, `warning`, `needs_review`) and names the worker's legal choices that need an
 *   Acceptance; `settle` classifies the lots at a termination (days, never amounts); `windows`
 *   gives the dates a lot's risk and cash-out are measured against; `thirteenthAdvance` says when
 *   the election of the 13th-salary advance may be made; `checkOpening` validates an opening-state
 *   row. Every answer carries the dataset pins it read. The `generic` pack implements none: on it,
 *   programming of a statutory regime answers `unsupported`.
 * - Rule Parameters: the notice days, the days above the band, the days before a holiday or rest
 *   day a period may not start in (statutory floors the pack reads from its dataset, improved only
 *   upwards by a Collective Agreement or a policy), and the alert lead (a Company Policy). Keys are
 *   `time-off.vacation_<name>` because a parameter key is `<module>.<name>`.
 */
import type { DatasetPin } from '../../../kernel/country';
import { definePort } from '../../../kernel/country';
import { defineRuleParameter } from '../../../kernel/rules';
import type { LocalDate } from '../../../kernel/time';

// ---------------------------------------------------------------------------------------------
// Levels and issues (ADR 0034)

/** The fixed level of a statutory check (ADR 0034); `needs_review` asks for a missing fact. */
export const CHECK_LEVELS = ['error', 'exception', 'warning', 'needs_review'] as const;
export type CheckLevel = (typeof CHECK_LEVELS)[number];

/** The worker's legal choices that are confirmed only by their own Acceptance. */
export const WORKER_CHOICES = ['split', 'cash_out', 'short_notice'] as const;
export type WorkerChoice = (typeof WORKER_CHOICES)[number];

/** One finding of a review: a code the copy names, its level, the period it is about and the law. */
export interface ProgrammingIssue {
  /** Snake-case code; copy at `huvela.pack.<pack>.time_off.vacation.checks.<code>`. */
  readonly code: string;
  readonly level: CheckLevel;
  /** Index of the period the issue is about, or `null` for the programming as a whole. */
  readonly periodIndex: number | null;
  /** Values for the copy: dates, counts, never personal values. */
  readonly params: Readonly<Record<string, string | number>>;
  /** The legal reference, read from the dataset. */
  readonly reference: string;
  /** For `needs_review`: the fact that is missing (`rest_day`, `school_calendar`, `lot`). */
  readonly missingFact?: string;
}

// ---------------------------------------------------------------------------------------------
// What a review reads

/** The lot a programming draws on, as the entitlements group holds it. */
export interface VacationLotFacts {
  readonly regimeCode: string;
  readonly sequence: number;
  readonly earnFrom: LocalDate;
  readonly earnTo: LocalDate;
  readonly availableFrom: LocalDate;
  readonly useBy: LocalDate | null;
  readonly state: 'accruing' | 'vested' | 'forfeited' | 'expired' | 'closed' | 'needs_review';
  /** Days the lot grants after the band (exact decimal as a number of whole or half days). */
  readonly entitledDays: number;
  /** Days still free on the lot before this programming: earned, minus taken, programmed, sold and reserved by others. */
  readonly freeDays: number;
}

/** A day in the days a period may not start before, as the calendar and the work pattern know it. */
export interface DayAheadFact {
  readonly date: LocalDate;
  readonly holiday: boolean;
  /** `unknown` while no work pattern covers the relationship and the rest day is only assumed. */
  readonly restDay: 'yes' | 'no' | 'unknown';
}

/** A student under the age the law names, with the school holidays HR recorded. */
export interface StudentFacts {
  readonly underAge: boolean;
  /** `null` while HR has not recorded the school calendar. */
  readonly schoolHolidays: readonly { readonly from: LocalDate; readonly to: LocalDate }[] | null;
}

export interface ProgrammingCheckInput {
  readonly regimeCode: string;
  readonly door: 'proposal' | 'employer';
  /** The day the programming is being decided: the notice runs from it. */
  readonly decidedOn: LocalDate;
  /** `null` when the opening state is missing: the review answers `needs_review`. */
  readonly lot: VacationLotFacts | null;
  /** The periods placed now, in date order. */
  readonly periods: readonly { readonly startsOn: LocalDate; readonly endsOn: LocalDate }[];
  /** Periods of the same lot programmed earlier and still in force. */
  readonly otherPeriods: readonly { readonly startsOn: LocalDate; readonly endsOn: LocalDate }[];
  /** Days sold with this programming, and already sold on the lot. */
  readonly soldDays: number;
  readonly soldAlready: number;
  /** The day the worker asked to sell days (the proposal's date, or the employer's record of it). */
  readonly soldRequestedOn: LocalDate | null;
  /** The day the notice is (or will be) given. */
  readonly noticeOn: LocalDate;
  /** The resolved Rule Parameters, with what the statute says when nothing improves it. */
  readonly parameters: { readonly noticeDays: number; readonly startRestrictedDays: number };
  /** For each period, the days after its start that the start restriction looks at, in order. */
  readonly daysAhead: readonly (readonly DayAheadFact[])[];
  readonly student: StudentFacts | null;
  /** The worked notice period of a termination, when one is running. */
  readonly workedNotice: { readonly from: LocalDate; readonly to: LocalDate } | null;
}

/** One period as the review counted it. */
export interface ReviewedPeriod {
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly days: number;
  /** Days of the period after the lot's concession deadline: payroll decides the double. */
  readonly lateDays: number;
  /** The statutory pay-by date before any banking-day shift (the area brings it forward on the calendar). */
  readonly payBy: LocalDate;
}

export type ProgrammingReview
  = | {
    readonly status: 'reviewed';
    readonly issues: readonly ProgrammingIssue[];
    readonly acceptances: readonly WorkerChoice[];
    readonly periods: readonly ReviewedPeriod[];
    /** What the review read: the notice it required, the days that may be sold and by when. */
    readonly notice: { readonly days: number; readonly latestOn: LocalDate };
    readonly cashOut: { readonly maxDays: number; readonly requestBy: LocalDate | null };
    readonly pins: readonly DatasetPin[];
  }
  | { readonly status: 'unsupported'; readonly reasonKey: string }
  | { readonly status: 'stale_dataset'; readonly key: string; readonly coverageUntil: LocalDate };

// ---------------------------------------------------------------------------------------------
// Termination

/** How a termination ends the relationship, as offboarding classifies it. */
export const SETTLEMENT_REASON_CLASSES = ['without_cause', 'for_cause', 'resignation', 'mutual_agreement', 'end_of_term', 'death', 'other'] as const;
export type SettlementReasonClass = (typeof SETTLEMENT_REASON_CLASSES)[number];

export interface SettlementLotFacts {
  readonly key: string;
  readonly sequence: number;
  readonly earnFrom: LocalDate;
  readonly earnTo: LocalDate;
  readonly useBy: LocalDate | null;
  readonly state: VacationLotFacts['state'];
  readonly entitledDays: number;
  /** Days taken or programmed to start on or before the legal end. */
  readonly takenDays: number;
  readonly soldDays: number;
  /** Unjustified absences counted in the period up to the legal end. */
  readonly unjustifiedDays: number;
}

export interface SettlementInput {
  readonly regimeCode: string;
  readonly legalEnd: LocalDate;
  readonly reasonClass: SettlementReasonClass;
  readonly lots: readonly SettlementLotFacts[];
  /** Whether the opening state is complete; when not, unknown lots answer `unknown`. */
  readonly openingComplete: boolean;
}

export const SETTLEMENT_KINDS = ['vested_unused', 'overdue', 'proportional', 'forfeited', 'unknown'] as const;
export type SettlementKind = (typeof SETTLEMENT_KINDS)[number];

export interface SettledLot {
  readonly key: string;
  readonly sequence: number;
  readonly earnFrom: LocalDate;
  readonly earnTo: LocalDate;
  readonly kind: SettlementKind;
  /** Days owed, as an exact decimal string (proportional days may be half days). */
  readonly days: string;
  readonly lateDays: string;
  readonly avos: number | null;
  readonly soldDays: number;
  readonly basis: readonly { readonly key: string; readonly params?: Readonly<Record<string, string | number>> }[];
}

export type SettlementReading
  = | { readonly status: 'settled'; readonly lots: readonly SettledLot[]; readonly pins: readonly DatasetPin[] }
    | { readonly status: 'unsupported'; readonly reasonKey: string }
    | { readonly status: 'stale_dataset'; readonly key: string; readonly coverageUntil: LocalDate };

// ---------------------------------------------------------------------------------------------
// Windows, the 13th advance and the opening state

export interface VacationWindows {
  /** The last day the worker may ask to sell days of a period, or `null` when the regime has no cash-out. */
  readonly cashOutRequestBy: LocalDate | null;
  /** The most days of the lot that may be sold (0 where the regime has no cash-out). */
  readonly cashOutMaxDays: number;
  readonly noticeDays: number;
  readonly paymentDaysBefore: number;
  readonly pins: readonly DatasetPin[];
}

export interface ThirteenthAdvanceWindow {
  readonly open: boolean;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly reference: string;
  readonly pins: readonly DatasetPin[];
}

/** One row of the opening-state sheet, as the import plan reads it. */
export interface OpeningRow {
  readonly regimeCode: string;
  readonly relationshipStart: LocalDate;
  readonly sequence: number;
  readonly earnFrom: LocalDate;
  readonly daysTaken: number;
  readonly daysSold: number;
  readonly unjustifiedAbsences: number;
  readonly cutoverDate: LocalDate;
}

/** What the vacation notice and the agreement to the worker's choices say: no amount, ever. */
export interface VacationDocumentFacts {
  readonly regimeCode: string;
  readonly employerName: string;
  readonly personName: string;
  readonly registrationNumber: string | null;
  readonly acquisition: { readonly from: LocalDate; readonly to: LocalDate } | null;
  readonly periods: readonly { readonly startsOn: LocalDate; readonly endsOn: LocalDate; readonly days: number }[];
  /** The day after the last period ends. */
  readonly returnOn: LocalDate;
  readonly soldDays: number;
  /** 1-based index of the period the days sold are paid with. */
  readonly soldWithPeriod: number;
  readonly thirteenthAdvance: boolean;
  readonly noticeOn: LocalDate;
  /** The worker's choices the agreement names. */
  readonly choices: readonly WorkerChoice[];
}

/** A generated document: its title and its HTML body, escaped by the pack. */
export interface RenderedDocument {
  readonly title: string;
  readonly fileName: string;
  readonly html: string;
}

export interface VacationRules {
  /** The regimes this implementation answers for (`br.clt_vacation`, `br.intern_recess`). */
  readonly regimes: readonly string[];
  review(input: ProgrammingCheckInput): ProgrammingReview;
  settle(input: SettlementInput): SettlementReading;
  windows(input: { regimeCode: string; earnTo: LocalDate; entitledDays: number; on: LocalDate }): VacationWindows | { readonly status: 'unsupported' | 'stale_dataset' };
  thirteenthAdvance(input: { year: number; on: LocalDate }): ThirteenthAdvanceWindow | null;
  /** The vacation notice (aviso de férias) in the country's language, with its legal reference. */
  notice(input: VacationDocumentFacts): RenderedDocument;
  /** The agreement to the worker's legal choices, naming the exact periods and days. */
  choicesAgreement(input: VacationDocumentFacts): RenderedDocument;
  /** Issues of an opening row as copy keys (an empty list accepts it). */
  checkOpening(row: OpeningRow): readonly { readonly column: string | null; readonly code: string; readonly params?: Readonly<Record<string, string | number>> }[];
  /**
   * The days an opening row's period loses for the unjustified absences the row reports (0 or a
   * negative number): the replay counts only the absences Huvela holds, so the period's band for
   * the absences before the cutover is posted as an adjustment.
   */
  openingReduction(input: { regimeCode: string; unjustifiedAbsences: number; on: LocalDate }): number;
}

export const vacationRulesPort = definePort<VacationRules>({
  name: 'time-off.vacation',
  statutory: true,
  labelKey: 'huvela.time_off_programming.ports.vacation',
});

// ---------------------------------------------------------------------------------------------
// Rule Parameters

/** Days of written notice before a vacation starts: the statute's 30, improved only upwards. */
export const vacationNoticeDaysParameter = defineRuleParameter({
  key: 'time-off.vacation_notice_days',
  type: 'integer',
  unit: 'day',
  labelKey: 'huvela.time_off_programming.parameters.notice_days',
});

/** Days of vacation above the band: 0 in the statute, raised by an agreement or a policy. */
export const vacationExtraDaysParameter = defineRuleParameter({
  key: 'time-off.vacation_extra_days',
  type: 'integer',
  unit: 'day',
  labelKey: 'huvela.time_off_programming.parameters.extra_days',
});

/** Days before a holiday or the weekly rest day in which a period may not start: stricter only. */
export const vacationStartRestrictedDaysParameter = defineRuleParameter({
  key: 'time-off.vacation_start_restricted_days',
  type: 'integer',
  unit: 'day',
  labelKey: 'huvela.time_off_programming.parameters.start_restricted_days',
});

/** The first alert lead before a lot's latest notice date (a Company Policy; 90 when unset). */
export const vacationAlertLeadDaysParameter = defineRuleParameter({
  key: 'time-off.vacation_alert_lead_days',
  type: 'integer',
  unit: 'day',
  labelKey: 'huvela.time_off_programming.parameters.alert_lead_days',
});

export * from './collective/ports';
