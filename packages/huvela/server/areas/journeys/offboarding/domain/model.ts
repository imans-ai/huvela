/**
 * The vocabulary of the Offboarding Case (ADR 0082, ADR 0083), pure:
 *
 * - The case's states `requested → planning → deciding → decided → communicated → closed`, plus
 *   `withdrawn` and `rejected`.
 * - Who discloses: an employer-initiated ending is undisclosed until the Communication; a
 *   resignation and a death are known from the start.
 * - Which Modalities are authorised by their approval and applied at the Communication (ADR 0082):
 *   a dismissal, a dismissal for cause and an early break of a term by the employer. The others are
 *   applied when approved, as any Movement.
 * - The Notice Record's fields, the Communication's, the Work Hand-over's, the Exit Conversation's
 *   and the Rehire Note's.
 * - The Dismissal Assessment's outcome: the strongest finding, where an `unknown` that HR attested
 *   counts as nothing found, and one that HR did not attest leaves the assessment open.
 */
import type { ProtectionOutcome, TerminationInitiator, TerminationModality } from '../../../people';

export const CASE_STATES = ['requested', 'planning', 'deciding', 'decided', 'communicated', 'closed', 'withdrawn', 'rejected'] as const;
export type CaseState = (typeof CASE_STATES)[number];

/** The states of a case that is still going: one per relationship at a time. */
export const OPEN_STATES = ['requested', 'planning', 'deciding', 'decided', 'communicated'] as const satisfies readonly CaseState[];
export const isOpen = (state: CaseState): boolean => (OPEN_STATES as readonly string[]).includes(state);

/** The states before the Communication, when the case may still be withdrawn as a whole. */
export const BEFORE_COMMUNICATION = ['requested', 'planning', 'deciding', 'decided'] as const satisfies readonly CaseState[];
export const isBeforeCommunication = (state: CaseState): boolean => (BEFORE_COMMUNICATION as readonly string[]).includes(state);

/** The Modalities whose approval authorises the termination and whose Communication applies it (ADR 0082). */
export const AUTHORIZED_MODALITIES = ['dismissal', 'dismissal_for_cause', 'early_term_break'] as const satisfies readonly TerminationModality[];
export const appliedAtCommunication = (modality: TerminationModality): boolean => (AUTHORIZED_MODALITIES as readonly string[]).includes(modality);

/** Whether a case starts undisclosed: an ending the employer starts, except a death. */
export function startsUndisclosed(input: { modality: TerminationModality; initiator: TerminationInitiator }): boolean {
  if (input.modality === 'resignation' || input.modality === 'death') return false;
  return input.initiator !== 'worker';
}

/** The Modalities a worker or a manager may ask for: a worker resigns; a manager asks for an employer's ending. */
export const WORKER_MODALITIES = ['resignation'] as const satisfies readonly TerminationModality[];
export const MANAGER_MODALITIES = ['dismissal', 'dismissal_for_cause', 'mutual_agreement', 'early_term_break', 'end_of_term'] as const satisfies readonly TerminationModality[];

/** The reason of the `people.movement_reason` Catalog a Modality starts from, when HR names none. */
export const REASON_OF_MODALITY: Readonly<Record<TerminationModality, string>> = {
  resignation: 'resignation',
  dismissal: 'dismissal_without_cause',
  dismissal_for_cause: 'dismissal_for_cause',
  mutual_agreement: 'mutual_agreement',
  end_of_term: 'end_of_term',
  early_term_break: 'dismissal_without_cause',
  death: 'death',
  engagement_end: 'end_of_term',
};

/** The Modality a termination reason names, for the termination step handed over from `people`; a dismissal otherwise. */
export function modalityOfReason(reasonCode: string): TerminationModality {
  const named = Object.entries(REASON_OF_MODALITY).find(([modality, reason]) => reason === reasonCode && modality !== 'early_term_break' && modality !== 'engagement_end');
  return (named?.[0] as TerminationModality | undefined) ?? 'dismissal';
}

// --------------------------------------------------------------------------------------------- the
// Notice Record

export const NOTIFYING_PARTIES = ['employer', 'worker'] as const;
export type NotifyingParty = (typeof NOTIFYING_PARTIES)[number];

/** How the notice is served (the people area's `NOTICE_REGIMES`, which the authority covers). */
export const REGIMES = ['worked', 'in_lieu', 'waived', 'none'] as const;
export type Regime = (typeof REGIMES)[number];

export const NOTICE_SOURCES = ['law', 'agreement', 'contract', 'organization'] as const;
export type NoticeSource = (typeof NOTICE_SOURCES)[number];

/** The worker's choice during a notice the employer gave and the worker works. */
export const REDUCED_HOURS_OPTIONS = ['two_hours_daily', 'seven_days'] as const;
export type ReducedHoursOption = (typeof REDUCED_HOURS_OPTIONS)[number];

/** The notice an employer gives by default when neither the contract nor the pack says (the `generic` pack's Organization default). */
export const DEFAULT_NOTICE_DAYS = 30;

/** The party that gives notice for a Modality: the worker resigns; everything else is the employer's notice. */
export const notifyingPartyOf = (modality: TerminationModality): NotifyingParty => (modality === 'resignation' ? 'worker' : 'employer');

/** The regime a Modality starts with when HR names none: no notice for cause or a death, worked otherwise. */
export function defaultRegime(modality: TerminationModality): Regime {
  if (modality === 'dismissal_for_cause' || modality === 'death' || modality === 'end_of_term' || modality === 'engagement_end') return 'none';
  return 'worked';
}

// --------------------------------------------------------------------------------------------- the
// Communication

export const COMMUNICATION_MODES = ['in_person', 'remote', 'registered_letter'] as const;
export type CommunicationMode = (typeof COMMUNICATION_MODES)[number];

export const ACKNOWLEDGEMENTS = ['acceptance', 'refused_with_witnesses', 'not_reached'] as const;
export type Acknowledgement = (typeof ACKNOWLEDGEMENTS)[number];

// --------------------------------------------------------------------------------------------- the
// Dismissal Assessment

export const FINDING_OUTCOMES = ['clear', 'warn', 'review', 'block', 'unknown'] as const;
export type FindingOutcome = (typeof FINDING_OUTCOMES)[number];

/** One finding of the assessment as stored: what the source reported, and HR's attestation when it could not say. */
export interface StoredFinding {
  readonly source: string;
  readonly code: string;
  readonly outcome: FindingOutcome;
  /** What HR attested for an `unknown` ("no committee mandate, no union office; held outside Huvela"). */
  readonly attestation: string | null;
  readonly attestedBy: string | null;
  readonly attestedAt: string | null;
}

const STRENGTH: Readonly<Record<'none' | 'warn' | 'review' | 'block', number>> = { none: 0, warn: 1, review: 2, block: 3 };

/** Whether every `unknown` finding has HR's attestation: then the assessment is complete. */
export const allAttested = (findings: readonly StoredFinding[]): boolean =>
  findings.every(finding => finding.outcome !== 'unknown' || finding.attestation !== null);

/**
 * The outcome the termination's route reads (people's `protection` fact): the strongest finding
 * (`warn` < `review` < `block`), `none` when nothing was found or every `unknown` was attested,
 * `unknown` while an `unknown` waits for its attestation. Missing information is never clear.
 */
export function strongestOutcome(findings: readonly StoredFinding[]): ProtectionOutcome {
  if (!allAttested(findings)) return 'unknown';
  let strongest: 'none' | 'warn' | 'review' | 'block' = 'none';
  for (const finding of findings) {
    if (finding.outcome === 'warn' || finding.outcome === 'review' || finding.outcome === 'block') {
      if (STRENGTH[finding.outcome] > STRENGTH[strongest]) strongest = finding.outcome;
    }
  }
  return strongest;
}

// ---------------------------------------------------------------------------------------------
// after the Communication

export const HANDOVER_STATES = ['open', 'agreed', 'done', 'not_needed'] as const;
export type HandoverState = (typeof HANDOVER_STATES)[number];

export const EXIT_STATES = ['scheduled', 'held', 'declined', 'not_offered'] as const;
export type ExitState = (typeof EXIT_STATES)[number];

/** The outcomes an Exit Conversation is recorded with. */
export const EXIT_OUTCOMES = ['held', 'declined'] as const;
export type ExitOutcome = (typeof EXIT_OUTCOMES)[number];

/**
 * The Departure Factors: why a person says they leave, kept with the Exit Conversation and never
 * with the Movement. A fixed starter list until the Organization's Catalog of them is built.
 */
export const DEPARTURE_FACTORS = [
  'pay_and_benefits', 'career_growth', 'management', 'workload', 'schedule', 'commute', 'work_environment', 'personal_reasons', 'relocation', 'studies', 'other',
] as const;
export type DepartureFactor = (typeof DEPARTURE_FACTORS)[number];

export const REHIRE_CATEGORIES = ['open_legal_matter', 'dismissal_for_cause', 'integrity_finding'] as const;
export type RehireCategory = (typeof REHIRE_CATEGORIES)[number];

export const REHIRE_STATES = ['set', 'confirmed'] as const;
export type RehireState = (typeof REHIRE_STATES)[number];

/** A Rehire Note lapses this many months after it is set unless HR names another day. */
export const REHIRE_NOTE_MONTHS = 24;
