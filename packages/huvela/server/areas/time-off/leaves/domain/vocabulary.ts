/**
 * The closed lists of operation group `leaves` and the pure state rules of its cases. Pure: imports
 * only the pure kernel modules.
 */
import { LocalDate } from '../../../../kernel/time';

/** Who handed a certificate in. */
export const CERTIFICATE_SUBMITTERS = ['self', 'manager', 'hr'] as const;
export type CertificateSubmitter = (typeof CERTIFICATE_SUBMITTERS)[number];

/** The review of a certificate's administrative facts (never of the diagnosis). */
export const CERTIFICATE_REVIEW_STATES = ['received', 'accepted', 'needs_information', 'rejected'] as const;
export type CertificateReviewState = (typeof CERTIFICATE_REVIEW_STATES)[number];

export const CERTIFICATE_DECISIONS = ['accepted', 'needs_information', 'rejected'] as const;
export type CertificateDecision = (typeof CERTIFICATE_DECISIONS)[number];

/** A certificate can be reviewed while it is received or waiting for information. */
export const isReviewable = (state: CertificateReviewState): boolean => state === 'received' || state === 'needs_information';

/** The states of a Return Case. */
export const RETURN_CASE_STATES = ['open', 'readaptation', 'appeal', 'returned', 'legal_decision'] as const;
export type ReturnCaseState = (typeof RETURN_CASE_STATES)[number];

/** Why a Return Case was opened. */
export const RETURN_CASE_REASONS = ['benefit_ceased', 'benefit_denied', 'fitness_unknown'] as const;
export type ReturnCaseReason = (typeof RETURN_CASE_REASONS)[number];

export const isClosedReturnCase = (state: ReturnCaseState): boolean => state === 'returned' || state === 'legal_decision';

/** The states of a Protection Fact. */
export const PROTECTION_STATES = ['proposed', 'confirmed', 'ended', 'dismissed'] as const;
export type ProtectionState = (typeof PROTECTION_STATES)[number];

/** Who recorded a Protection Fact. */
export const PROTECTION_SOURCES = ['pack', 'hr', 'self'] as const;
export type ProtectionSource = (typeof PROTECTION_SOURCES)[number];

/**
 * The moves of a Benefit Case. A case starts `to_request` (or `not_required` when the absence stays
 * inside the employer-paid days); a decision is `granted` or `denied`; a denial may be appealed; a
 * granted benefit ceases. A step not listed is refused.
 */
const BENEFIT_MOVES: Readonly<Record<string, readonly string[]>> = {
  not_required: ['to_request'],
  to_request: ['requested', 'not_required'],
  requested: ['under_review', 'granted', 'denied'],
  under_review: ['granted', 'denied'],
  granted: ['ceased'],
  denied: ['appeal', 'to_request'],
  appeal: ['granted', 'denied'],
  ceased: ['to_request'],
};

export function canMoveBenefit(from: string, to: string): boolean {
  return (BENEFIT_MOVES[from] ?? []).includes(to);
}

/** Whether a Benefit Case state, with the fitness answer, needs a Return Case. */
export function needsReturnCase(state: string, fitness: string): boolean {
  return (state === 'ceased' || state === 'denied') && (fitness === 'unfit' || fitness === 'unknown' || fitness === 'pending');
}

/** The days between two dates, both counted. */
export const inclusiveDays = (from: LocalDate, to: LocalDate): number => LocalDate.daysBetween(from, to) + 1;

/**
 * The window a cap counts in, ending on `on`: the 12 months before, the calendar year, or `null`
 * for windows the caller bounds itself (per event, per pregnancy).
 */
export function capWindow(window: string, on: LocalDate): { from: LocalDate; to: LocalDate } | null {
  if (window === 'rolling_12_months') return { from: LocalDate.addDays(LocalDate.addYears(on, -1), 1), to: on };
  if (window === 'calendar_year') {
    const { year } = LocalDate.parts(on);
    return { from: LocalDate.of(year, 1, 1), to: LocalDate.of(year, 12, 31) };
  }
  return null;
}

/** How much of `quantity` a new absence would use beyond a cap, given what is already used. */
export function beyondCap(input: { cap: number; used: number; requested: number }): number {
  return Math.max(0, input.used + input.requested - input.cap);
}

// ---------------------------------------------------------------------------------------------
// The vocabulary of the group's pack ports, re-exported by `../ports.ts`

/** The cases a sickness or accident absence is: the core category decides which. */
export const SICKNESS_CATEGORIES = ['sickness', 'work_accident'] as const;
export type SicknessCategory = (typeof SICKNESS_CATEGORIES)[number];

/** The states of a Benefit Case. */
export const BENEFIT_STATES = ['not_required', 'to_request', 'requested', 'under_review', 'granted', 'denied', 'appeal', 'ceased'] as const;
export type BenefitState = (typeof BENEFIT_STATES)[number];

/** How HR settles the stretch after a denied benefit, among the outcomes the pack offers. */
export const DENIAL_OUTCOMES = ['employer_paid_leave', 'unpaid_leave', 'unjustified', 'return_to_work', 'appeal'] as const;
export type DenialOutcome = (typeof DENIAL_OUTCOMES)[number];

export const PARENTAL_EVENTS = ['birth', 'adoption', 'guardianship', 'miscarriage', 'stillbirth'] as const;
export type ParentalEvent = (typeof PARENTAL_EVENTS)[number];

export const PARENT_ROLES = ['birth_parent', 'other_parent', 'adoptive_parent'] as const;
export type ParentRole = (typeof PARENT_ROLES)[number];

export const CAP_WINDOWS = ['rolling_12_months', 'calendar_year', 'per_event', 'per_pregnancy'] as const;
export type CapWindow = (typeof CAP_WINDOWS)[number];

export const REPORTING_STATUSES = ['required', 'optional', 'not_required', 'needs_review', 'unsupported'] as const;
export type ReportingStatus = (typeof REPORTING_STATUSES)[number];

export const PROTECTION_BASES = ['pregnancy', 'work_accident', 'paternity'] as const;
export type ProtectionBasis = (typeof PROTECTION_BASES)[number];

export const FITNESS_ANSWERS = ['fit', 'unfit', 'restricted', 'pending', 'unknown'] as const;
export type FitnessAnswer = (typeof FITNESS_ANSWERS)[number];

/** A rule a pack could not settle from the facts given: shown to HR, never guessed. */
export interface LeaveIssue {
  readonly code: string;
  readonly level: 'error' | 'exception' | 'warning' | 'needs_review';
  /** Copy key under `huvela.pack.<pack>.time_off.leaves.issues`. */
  readonly messageKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}
