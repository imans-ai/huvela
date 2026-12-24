/**
 * Ports declared by operation group `leaves` of the `time-off` area. Re-exported by the area's
 * `ports.ts`, the file Country Packs import.
 *
 * Country Pack ports (statutory: the `generic` pack implements none, so the screens say the
 * Organization records only):
 *
 * - `time-off.leaves` (`leavesPort`): the leave rules of a country. How a sickness or accident
 *   Absence splits into an employer-paid and a benefit-pending stretch, the benefit kind and what a
 *   benefit decision does to the stretch, the employer-paid days already used by linked spells, the
 *   return-exam threshold, the durations of the parental leaves read from dated Statutory Datasets,
 *   and the window caps and statutory durations of justified absences.
 * - `time-off.reporting` (`reportingPort`): the reportable stretches of an Absence for the
 *   obligations area, each with its motive code, dataset version and fingerprint.
 * - `time-off.protection` (`protectionPort`): the Protection Facts leave events propose, with
 *   their windows.
 *
 * A port other areas implement: `fitnessForReturn` (occupational health), registered with
 * `registerFitnessForReturn`; without it the answer is `unknown`.
 *
 * Every answer that depends on a fact the caller did not give, or on a rule the pack marks as
 * needing a specialist, says `needs_review` instead of guessing.
 */
import { type DatasetPin, definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { Payer, PlannedSegment } from '../absences/ports';
import type {
  BenefitState, CapWindow, DenialOutcome, FitnessAnswer, LeaveIssue, ParentRole, ParentalEvent, ProtectionBasis, ReportingStatus, SicknessCategory,
} from './domain/vocabulary';

export {
  BENEFIT_STATES, CAP_WINDOWS, DENIAL_OUTCOMES, FITNESS_ANSWERS, PARENTAL_EVENTS, PARENT_ROLES, PROTECTION_BASES, REPORTING_STATUSES, SICKNESS_CATEGORIES,
} from './domain/vocabulary';
export type {
  BenefitState, CapWindow, DenialOutcome, FitnessAnswer, LeaveIssue, ParentRole, ParentalEvent, ProtectionBasis, ReportingStatus, SicknessCategory,
} from './domain/vocabulary';

// ---------------------------------------------------------------------------------------------
// Sickness and accident

/** What the pack is told about a sickness or accident absence to split it. */
export interface SicknessFacts {
  readonly category: SicknessCategory;
  readonly startsOn: LocalDate;
  /** The last day away, or the expected one; `null` when open-ended. */
  readonly endsOn: LocalDate | null;
  /** Employer-paid days already used by spells the clinical reviewer linked to this one. */
  readonly employerPaidDaysUsed: number;
  /** The Benefit Case as it stands; `null` before one exists. */
  readonly benefit: {
    readonly state: BenefitState;
    readonly grantedFrom: LocalDate | null;
    readonly ceasedOn: LocalDate | null;
    readonly denialOutcome: DenialOutcome | null;
  } | null;
}

export interface SicknessSplit {
  readonly stretches: readonly PlannedSegment[];
  /** The first day a benefit would be due, or `null` when the absence stays inside the employer-paid days. */
  readonly benefitFrom: LocalDate | null;
  /** The pack's benefit kind for the Benefit Case, or `null` when none is required. */
  readonly benefitKind: string | null;
  readonly pins: readonly DatasetPin[];
  readonly issues: readonly LeaveIssue[];
}

// ---------------------------------------------------------------------------------------------
// Parental leaves

/** What HR records about a parental leave; the end and the stretches are computed. */
export interface ParentalFacts {
  readonly event: ParentalEvent;
  readonly role: ParentRole;
  /** The expected date of the event (birth), when known. */
  readonly expectedOn: LocalDate | null;
  /** The date of the event; `null` while it has not happened (a maternity leave started before the birth). */
  readonly eventOn: LocalDate | null;
  /** The first day of the leave as chosen. */
  readonly leaveStart: LocalDate;
  /** The worker asked for the Empresa Cidadã extension. */
  readonly extensionRequested: boolean;
  /** The Legal Entity is enrolled in the programme on the date; `null` while the pack keeps no enrolment for it. */
  readonly employerEnrolled: boolean | null;
  /** Hospitalisation after the birth (mother or child), with its discharge, evidenced. */
  readonly hospitalisation: { readonly from: LocalDate; readonly dischargedOn: LocalDate | null } | null;
  /** Days a Collective Agreement or a policy adds above the dataset (Rule Parameter `*.extra_days`). */
  readonly extraDays: number;
}

export interface ParentalPlan {
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  /** The statutory days and each extension, in order, with their payers. */
  readonly stretches: readonly PlannedSegment[];
  readonly statutoryDays: number;
  readonly extensionDays: number;
  /** The pack's Absence Type code the leave is recorded under. */
  readonly typeCode: string;
  readonly pins: readonly DatasetPin[];
  readonly issues: readonly LeaveIssue[];
}

// ---------------------------------------------------------------------------------------------
// Justified absences and window caps

/** A statutory cap on a type: at most `quantity` in `window`. */
export interface WindowCap {
  readonly quantity: number;
  readonly unit: 'days' | 'occurrences';
  readonly window: CapWindow;
  /** The Rule Parameter that may improve it (`time_off.<group>.<name>`), when one exists. */
  readonly parameter: string | null;
}

/** The statutory duration and cap of a justified absence (CLT art. 473 and special laws); its treatment is the treatment port's. */
export interface JustifiedAbsenceRule {
  /** The pack's Absence Type code. */
  readonly typeCode: string;
  /** Days granted per event, or `null` when it is "the time needed". */
  readonly days: number | null;
  /** Consecutive calendar days, or days that may be taken apart. */
  readonly consecutive: boolean;
  readonly cap: WindowCap | null;
  /** The Rule Parameter that may improve the days, when one exists. */
  readonly parameter: string | null;
  readonly legalSource: string;
}

// ---------------------------------------------------------------------------------------------
// The port

export interface LeavesPort {
  /** Splits a sickness or accident absence into its stretches. */
  sicknessSplit(facts: SicknessFacts): SicknessSplit;
  /** The employer-paid days spells inside the aggregation window use up, for "already used: N". */
  employerPaidDaysUsed(spells: readonly { readonly startsOn: LocalDate; readonly endsOn: LocalDate }[], startsOn: LocalDate): { days: number; windowDays: number };
  /** Whether a return exam is required before work resumes after this absence. */
  returnExamRequired(input: { category: string; startsOn: LocalDate; endsOn: LocalDate }): boolean;
  /** Computes a parental leave from the dated datasets. */
  parentalPlan(facts: ParentalFacts): ParentalPlan;
  /** The statutory justified absences the pack knows, on a date. */
  justifiedAbsences(on: LocalDate): readonly JustifiedAbsenceRule[];
  /** The cap of a statutory type on a date, or `null` when it has none. */
  windowCap(typeCode: string, on: LocalDate): WindowCap | null;
}

export const leavesPort = definePort<LeavesPort>({
  name: 'time-off.leaves',
  statutory: true,
  labelKey: 'huvela.time_off.leaves.ports.leaves',
});

// ---------------------------------------------------------------------------------------------
// Reportable leaves

/** What the reporting port is told about one Absence. */
export interface ReportableAbsenceFacts {
  readonly absenceId: Id;
  readonly category: string;
  readonly typeCode: string;
  readonly startsOn: LocalDate;
  readonly expectedEnd: LocalDate | null;
  readonly actualEnd: LocalDate | null;
  readonly stretches: readonly { readonly kind: string; readonly startsOn: LocalDate; readonly endsOn: LocalDate | null; readonly payer: Payer }[];
}

export interface ReportableStretch {
  readonly status: ReportingStatus;
  /** The official motive code, or `null` where the pack's table does not give it (the dataset is then marked incomplete). */
  readonly motiveCode: string | null;
  readonly dataset: DatasetPin | null;
  readonly start: LocalDate;
  readonly expectedEnd: LocalDate | null;
  readonly actualEnd: LocalDate | null;
  /** Copy key of how the deadline is counted; `null` when the pack does not know it. */
  readonly deadlineRuleKey: string | null;
  /** A hash of what would be reported; a change after filing reopens the filing Formality. */
  readonly fingerprint: string;
}

export interface ReportingPort {
  reportableLeaves(facts: ReportableAbsenceFacts): readonly ReportableStretch[];
}

export const reportingPort = definePort<ReportingPort>({
  name: 'time-off.reporting',
  statutory: true,
  labelKey: 'huvela.time_off.leaves.ports.reporting',
});

// ---------------------------------------------------------------------------------------------
// Protection Facts

/** A leave event the protection port is asked about. */
export type ProtectionEvent
  = | { readonly kind: 'pregnancy_notice'; readonly confirmedOn: LocalDate; readonly expectedOn: LocalDate | null; readonly birthOn: LocalDate | null }
    | { readonly kind: 'accident_benefit_ceased'; readonly ceasedOn: LocalDate; readonly benefitDays: number }
    | { readonly kind: 'paternity_leave'; readonly startsOn: LocalDate; readonly endsOn: LocalDate };

export interface ProposedProtection {
  readonly basis: ProtectionBasis;
  readonly windowFrom: LocalDate;
  /** `null` while the end depends on a date not yet known (a birth still expected). */
  readonly windowTo: LocalDate | null;
  /** Copy key of how the window is counted, shown when `windowTo` is open. */
  readonly ruleKey: string;
  readonly pins: readonly DatasetPin[];
  readonly issues: readonly LeaveIssue[];
}

export interface ProtectionPort {
  protectionFacts(event: ProtectionEvent): readonly ProposedProtection[];
}

export const protectionPort = definePort<ProtectionPort>({
  name: 'time-off.protection',
  statutory: true,
  labelKey: 'huvela.time_off.leaves.ports.protection',
});

// ---------------------------------------------------------------------------------------------
// Fitness for return (implemented by occupational health)

/** Occupational health's answer about a return; registered from its composition file. */
export type FitnessForReturn = (ctx: OperationContext, input: { relationshipId: Id; absenceId: Id }) => Promise<FitnessAnswer>;

let fitness: FitnessForReturn | null = null;

/** Registers occupational health's `fitnessForReturn`; returns the unregistration, for tests. */
export function registerFitnessForReturn(answer: FitnessForReturn): () => void {
  fitness = answer;
  return () => {
    if (fitness === answer) fitness = null;
  };
}

/** The registered answer, or `null` while no area implements it. */
export function fitnessForReturnPort(): FitnessForReturn | null {
  return fitness;
}
