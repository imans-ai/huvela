/**
 * The response types of the `leaves` group's routes, mirrored for the client (client code never
 * imports server types, ADR 0010), the closed lists the forms offer and pure display helpers.
 */
export const BENEFIT_STATES = ['not_required', 'to_request', 'requested', 'under_review', 'granted', 'denied', 'appeal', 'ceased'] as const;
export type BenefitState = (typeof BENEFIT_STATES)[number];

export const DENIAL_OUTCOMES = ['employer_paid_leave', 'unpaid_leave', 'unjustified', 'return_to_work', 'appeal'] as const;
export type DenialOutcome = (typeof DENIAL_OUTCOMES)[number];

export const CERTIFICATE_STATES = ['received', 'accepted', 'needs_information', 'rejected'] as const;
export type CertificateState = (typeof CERTIFICATE_STATES)[number];

export const CERTIFICATE_DECISIONS = ['accepted', 'needs_information', 'rejected'] as const;
export type CertificateDecision = (typeof CERTIFICATE_DECISIONS)[number];

export const RETURN_CASE_STATES = ['open', 'readaptation', 'appeal', 'returned', 'legal_decision'] as const;
export type ReturnCaseState = (typeof RETURN_CASE_STATES)[number];

export const RETURN_CASE_REASONS = ['benefit_ceased', 'benefit_denied', 'fitness_unknown'] as const;
export type ReturnCaseReason = (typeof RETURN_CASE_REASONS)[number];

export const FITNESS_ANSWERS = ['fit', 'unfit', 'restricted', 'pending', 'unknown'] as const;
export type FitnessAnswer = (typeof FITNESS_ANSWERS)[number];

export const PARENTAL_EVENTS = ['birth', 'adoption', 'guardianship', 'miscarriage', 'stillbirth'] as const;
export type ParentalEvent = (typeof PARENTAL_EVENTS)[number];

export const PARENT_ROLES = ['birth_parent', 'other_parent', 'adoptive_parent'] as const;
export type ParentRole = (typeof PARENT_ROLES)[number];

export type ProtectionBasis = 'pregnancy' | 'work_accident' | 'paternity';
export type ProtectionState = 'proposed' | 'confirmed' | 'ended' | 'dismissed';

export const LEAVE_FILTERS = ['open', 'benefit_due', 'return_due', 'return_cases', 'all'] as const;
export type LeaveFilter = (typeof LEAVE_FILTERS)[number];

export interface LeaveIssue {
  readonly code: string;
  readonly level: 'error' | 'exception' | 'warning' | 'needs_review';
  readonly messageKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface LeaveCase {
  readonly absenceId: string;
  readonly personId: string;
  readonly relationshipId: string;
  readonly personName: string;
  readonly category: 'sickness' | 'work_accident' | 'parental';
  readonly typeCode: string;
  readonly state: 'reported' | 'confirmed';
  readonly startsOn: string;
  readonly endsOn: string | null;
  readonly expectedEnd: string | null;
  readonly expectedEndEstimated: boolean;
  readonly actualReturnOn: string | null;
  readonly benefitCaseId: string | null;
  readonly benefitState: BenefitState | null;
  readonly benefitDueFrom: string | null;
  readonly returnCaseState: ReturnCaseState | null;
  readonly certificatesWaiting: number;
  readonly benefitRequestDue: boolean;
  readonly returnNotRecorded: boolean;
}

export interface LeaveCases {
  readonly today: string;
  readonly items: readonly LeaveCase[];
}

export interface Certificate {
  readonly id: string;
  readonly personId: string;
  readonly relationshipId: string;
  readonly personName: string;
  readonly absenceId: string | null;
  readonly absenceStartsOn: string | null;
  readonly absenceEndsOn: string | null;
  readonly receivedAt: string;
  readonly submittedBy: 'self' | 'manager' | 'hr';
  readonly issuedOn: string | null;
  readonly daysRecommended: number | null;
  readonly periodFrom: string | null;
  readonly periodTo: string | null;
  readonly issuerName: string | null;
  readonly issuerRegistration: string | null;
  readonly reviewState: CertificateState;
  readonly reviewNote: string | null;
  readonly hasFile: boolean;
  readonly beyondRecordedEnd: boolean;
  readonly earlierSpellNearby: boolean;
  readonly version: number;
}

export interface CertificateQueue {
  readonly items: readonly Certificate[];
  readonly total: number;
}

export interface BenefitCase {
  readonly id: string;
  readonly benefitKind: string;
  readonly state: BenefitState;
  readonly dueFrom: string | null;
  readonly protocol: string | null;
  readonly requestedOn: string | null;
  readonly decidedOn: string | null;
  readonly grantedFrom: string | null;
  readonly grantedUntil: string | null;
  readonly ceasedOn: string | null;
  readonly denialOutcome: DenialOutcome | null;
  readonly note: string | null;
  readonly hasEvidence: boolean;
  readonly version: number;
}

export interface ReturnCase {
  readonly id: string;
  readonly state: ReturnCaseState;
  readonly reason: ReturnCaseReason;
  readonly fitness: FitnessAnswer;
  readonly openedOn: string;
  readonly decidedOn: string | null;
  readonly note: string | null;
  readonly version: number;
}

export interface ParentalFacts {
  readonly id: string;
  readonly event: ParentalEvent;
  readonly role: ParentRole;
  readonly expectedOn: string | null;
  readonly eventOn: string | null;
  readonly extensionRequested: boolean;
  readonly hospitalisationFrom: string | null;
  readonly dischargedOn: string | null;
  readonly statutoryDays: number;
  readonly extensionDays: number;
  readonly issues: readonly LeaveIssue[];
  readonly version: number;
}

export interface Protection {
  readonly id: string;
  readonly relationshipId: string;
  readonly absenceId: string | null;
  readonly basis: ProtectionBasis | null;
  readonly windowFrom: string;
  readonly windowTo: string | null;
  readonly ruleKey: string | null;
  readonly state: ProtectionState;
  readonly source: 'pack' | 'hr' | 'self';
  readonly confirmedOn: string | null;
  readonly expectedOn: string | null;
  readonly issues: readonly LeaveIssue[];
  readonly note: string | null;
  readonly version: number;
}

export interface Clinical {
  readonly diagnosisCode: string | null;
  readonly diagnosisAuthorised: boolean;
  readonly continuesAbsenceId: string | null;
  readonly candidates: readonly { readonly absenceId: string; readonly startsOn: string; readonly endsOn: string }[];
}

export interface LeaveDetail {
  readonly absenceId: string;
  readonly category: string;
  readonly certificates: readonly Certificate[];
  readonly benefitCase: BenefitCase | null;
  readonly returnCases: readonly ReturnCase[];
  readonly parental: ParentalFacts | null;
  readonly protections: readonly Protection[];
  readonly employerPaidDaysUsed: number;
  readonly issues: readonly LeaveIssue[];
  readonly returnExamRequired: boolean;
  /** Occupational health's answer about the return; `null` when no exam is required and no Return Case is open. */
  readonly returnCheck: { readonly examRequired: boolean; readonly fitness: FitnessAnswer } | null;
  readonly clinical: Clinical | null;
  readonly canManage: boolean;
  readonly canReview: boolean;
}

export interface MyLeaveAbsence {
  readonly absenceId: string;
  /** `null` when the person does not hold the class Permission that shows a health category. */
  readonly category: string | null;
  readonly state: 'reported' | 'confirmed';
  readonly startsOn: string;
  readonly endsOn: string | null;
  readonly expectedEnd: string | null;
  readonly certificateNeeded: boolean;
}

export interface MyCertificate {
  readonly id: string;
  readonly absenceId: string | null;
  readonly receivedAt: string;
  readonly reviewState: CertificateState;
  readonly reviewNote: string | null;
  readonly hasFile: boolean;
}

export interface MyLeaves {
  readonly linked: boolean;
  readonly absences: readonly MyLeaveAbsence[];
  readonly certificates: readonly MyCertificate[];
  readonly protections: readonly Protection[];
  readonly noticeReachDays: number;
}

export interface ParentalPlan {
  readonly startsOn: string;
  readonly endsOn: string;
  readonly stretches: readonly { readonly kind: string; readonly startsOn: string; readonly endsOn: string | null; readonly treatment: { readonly payer: string } }[];
  readonly statutoryDays: number;
  readonly extensionDays: number;
  readonly typeCode: string;
  readonly issues: readonly LeaveIssue[];
}

export interface LeavePersonMatch {
  readonly personId: string;
  readonly relationshipId: string | null;
  readonly displayName: string;
}

/** The colour of a Benefit Case state. */
export function benefitColor(state: BenefitState | null): 'neutral' | 'warning' | 'success' | 'error' | 'info' {
  if (state === 'granted') return 'success';
  if (state === 'denied' || state === 'ceased') return 'error';
  if (state === 'to_request') return 'warning';
  if (state === 'requested' || state === 'under_review' || state === 'appeal') return 'info';
  return 'neutral';
}

/** The colour of a certificate's review state. */
export function certificateColor(state: CertificateState): 'neutral' | 'warning' | 'success' | 'error' {
  if (state === 'accepted') return 'success';
  if (state === 'rejected') return 'error';
  if (state === 'needs_information') return 'warning';
  return 'neutral';
}

/** The next steps a Benefit Case may take from a state, in the order the form offers them. */
export function benefitNextStates(state: BenefitState): readonly BenefitState[] {
  const moves: Readonly<Record<BenefitState, readonly BenefitState[]>> = {
    not_required: ['to_request'],
    to_request: ['requested', 'not_required'],
    requested: ['under_review', 'granted', 'denied'],
    under_review: ['granted', 'denied'],
    granted: ['ceased'],
    denied: ['appeal', 'to_request'],
    appeal: ['granted', 'denied'],
    ceased: ['to_request'],
  };
  return moves[state];
}

/** How the return check shows an answer: a colour and an icon beside the words, never the colour alone. */
export function returnCheckDisplay(fitness: FitnessAnswer): { color: 'neutral' | 'warning' | 'success' | 'error' | 'info'; icon: string } {
  if (fitness === 'fit') return { color: 'success', icon: 'i-lucide-circle-check' };
  if (fitness === 'restricted') return { color: 'warning', icon: 'i-lucide-circle-alert' };
  if (fitness === 'unfit') return { color: 'error', icon: 'i-lucide-circle-x' };
  if (fitness === 'pending') return { color: 'info', icon: 'i-lucide-calendar-clock' };
  return { color: 'neutral', icon: 'i-lucide-circle-help' };
}
