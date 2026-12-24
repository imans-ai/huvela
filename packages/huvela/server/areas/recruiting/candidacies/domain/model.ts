/**
 * The closed vocabulary of Candidacies and the pure rules over it: the guards of a move, a close
 * and a reopen, who may write a note of each visibility, and the role projection that decides what
 * each member of a hiring team sees of a Candidacy (the visibility table), with the identity
 * hidden until a stage (ADR 0073).
 */
import { type CloseOutcome, STAGE_KINDS, type StageKind } from '../../configuration/domain/model';

/** A Candidacy is in the pipeline or closed with an outcome. */
export const CANDIDACY_STATES = ['active', 'closed'] as const;
export type CandidacyState = (typeof CANDIDACY_STATES)[number];

/** How the Person came to the Opening. */
export const CANDIDACY_ORIGINS = ['applied', 'sourced', 'referred', 'internal', 'agency', 'transferred', 'imported'] as const;
export type CandidacyOrigin = (typeof CANDIDACY_ORIGINS)[number];

/** Who closed it: the Organization, or the candidate's own choice. */
export const CLOSE_INITIATORS = ['organization', 'candidate'] as const;
export type CloseInitiator = (typeof CLOSE_INITIATORS)[number];

/** What a transition records. `past_hire` is the hire recorded by `recordPastHire`. */
export const TRANSITION_EVENTS = ['created', 'moved', 'closed', 'reopened', 'past_hire', 'hire_cancelled'] as const;
export type TransitionEvent = (typeof TRANSITION_EVENTS)[number];

/** How a withdrawal reached the recruiter: staff record it in the shape the Guest action will have. */
export const WITHDRAWAL_MEANS = ['phone', 'email_external', 'messaging_external', 'in_person', 'letter'] as const;
export type WithdrawalMeans = (typeof WITHDRAWAL_MEANS)[number];

/** Who reads a note: the whole team, or the recruiters only. */
export const NOTE_VISIBILITIES = ['team', 'recruiters'] as const;
export type NoteVisibility = (typeof NOTE_VISIBILITIES)[number];

/** The role a viewer reads a Candidacy in: a Grant reads it as a recruiter. */
export const VIEWER_ROLES = ['recruiter', 'hiring_manager', 'interviewer'] as const;
export type ViewerRole = (typeof VIEWER_ROLES)[number];

/** Longest note, close note and reason. */
export const MAX_TEXT = 4000;

/** The position of a stage kind in the pipeline order of the kinds. */
export const kindRank = (kind: StageKind): number => STAGE_KINDS.indexOf(kind);

// ---------------------------------------------------------------------------------------------
// Guards

/** A stage as a guard sees it: its kind and its index among the Opening's live stages (`null`: retired). */
export interface StageFacts {
  readonly id: string;
  readonly kind: StageKind;
  readonly index: number | null;
}

export interface MoveFacts {
  readonly state: CandidacyState;
  /** Whether the Opening takes moves: open or paused and not filled (guard 4). */
  readonly openingTakesMoves: boolean;
  readonly from: StageFacts;
  readonly to: StageFacts;
  /** Whether a current Decision `advance_to_offer` exists (guard 2); recorded by the evaluation group. */
  readonly advanceDecided: boolean;
}

export type MoveCheck
  = | { readonly ok: true; readonly warning: 'backward' | 'skip' | null }
    | { readonly ok: false; readonly rule: 'candidacy_closed' | 'same_stage' | 'stage_retired' | 'opening_not_live' | 'offer_needs_decision' };

/**
 * The guards of a move: a closed Candidacy changes only by a reopen (1); entering the `offer` stage
 * needs a Decision to advance (2); on a filled, closed or cancelled Opening nothing moves but
 * towards closure (4). Any live stage is a target, forward, backward or skipping; backward and
 * skipping moves only warn. (Guard 3, `hired` only through an offer or a past hire, is the
 * close's.)
 */
export function moveCheck(facts: MoveFacts): MoveCheck {
  if (facts.state === 'closed') return { ok: false, rule: 'candidacy_closed' };
  if (facts.to.index === null) return { ok: false, rule: 'stage_retired' };
  if (facts.to.id === facts.from.id) return { ok: false, rule: 'same_stage' };
  if (!facts.openingTakesMoves) return { ok: false, rule: 'opening_not_live' };
  if (facts.to.kind === 'offer' && !facts.advanceDecided) return { ok: false, rule: 'offer_needs_decision' };
  if (facts.from.index !== null && facts.to.index < facts.from.index) return { ok: true, warning: 'backward' };
  if (facts.from.index !== null && facts.to.index > facts.from.index + 1) return { ok: true, warning: 'skip' };
  return { ok: true, warning: null };
}

export interface CloseFacts {
  readonly state: CandidacyState;
  readonly reason: { readonly outcome: CloseOutcome; readonly active: boolean; readonly requiresNote: boolean; readonly code: string };
  readonly note: string | null;
}

export type CloseCheck
  = | { readonly ok: true }
    | { readonly ok: false; readonly rule: 'candidacy_closed' | 'reason_inactive' | 'hired_needs_offer' | 'note_required' };

/**
 * The guards of a close: an active Candidacy, an active reason, never `hired` (guard 3: only an
 * accepted offer or a recorded past hire writes it), and a note where the reason asks for one or is
 * `other`.
 */
export function closeCheck(facts: CloseFacts): CloseCheck {
  if (facts.state === 'closed') return { ok: false, rule: 'candidacy_closed' };
  if (!facts.reason.active) return { ok: false, rule: 'reason_inactive' };
  if (facts.reason.outcome === 'hired') return { ok: false, rule: 'hired_needs_offer' };
  if ((facts.reason.requiresNote || facts.reason.code === 'other') && (facts.note === null || facts.note.trim() === '')) return { ok: false, rule: 'note_required' };
  return { ok: true };
}

export interface ReopenFacts {
  readonly state: CandidacyState;
  readonly outcome: CloseOutcome | null;
  /** Whether the Opening is open or paused (a closed or cancelled one stays closed). */
  readonly openingLive: boolean;
  readonly reason: string | null;
}

export type ReopenCheck
  = | { readonly ok: true }
    | { readonly ok: false; readonly rule: 'candidacy_active' | 'hired_cannot_reopen' | 'opening_not_live' | 'reason_required' };

/** The guards of a reopen: a closed, not hired Candidacy of a live Opening, with a reason. */
export function reopenCheck(facts: ReopenFacts): ReopenCheck {
  if (facts.state === 'active') return { ok: false, rule: 'candidacy_active' };
  if (facts.outcome === 'hired') return { ok: false, rule: 'hired_cannot_reopen' };
  if (!facts.openingLive) return { ok: false, rule: 'opening_not_live' };
  if (facts.reason === null || facts.reason.trim() === '') return { ok: false, rule: 'reason_required' };
  return { ok: true };
}

// --------------------------------------------------------------------------------------------- The
// role projection

/**
 * Whether the hiring managers and interviewers see who the candidate is: always, unless the Opening
 * hides the identity until a stage kind and the Candidacy has not reached that kind or a later one.
 * Recruiters always see it.
 */
export function identityRevealed(hiddenUntil: StageKind | null, furthest: StageKind | null): boolean {
  if (hiddenUntil === null) return true;
  if (furthest === null) return false;
  return kindRank(furthest) >= kindRank(hiddenUntil);
}

/** What a viewer sees of one Candidacy, beyond what the access module's Data Classes already removed. */
export interface Sight {
  /** The name; otherwise the Candidacy's number stands in ("Candidate 12"). */
  readonly name: boolean;
  /** E-mail and phone (`personal_identity`). */
  readonly contacts: boolean;
  /** The CV file. */
  readonly cv: boolean;
  /** The structured professional profile (headline, experience, education, languages). */
  readonly profile: boolean;
  /** Tags and preferences of the Talent Profile. */
  readonly tags: boolean;
  readonly closeReason: boolean;
  readonly closeNote: boolean;
  /** Notes of visibility `team`. */
  readonly teamNotes: boolean;
  /** Notes of visibility `recruiters`. */
  readonly recruiterNotes: boolean;
  /** Messages and the "cannot be informed" reason. */
  readonly messages: boolean;
  /** Earlier Candidacies of the Person. */
  readonly history: boolean;
}

/**
 * The visibility table: a recruiter sees everything; a hiring
 * manager sees the profile and team notes, the close reason without its note, and the name, CV and
 * nothing of contacts only once the identity is revealed; an interviewer sees the profile and the
 * name once revealed, and team notes only after submitting a scorecard (`scorecardSubmitted`, which
 * the evaluation group answers; false until then). Neither sees contacts, tags, preferences,
 * Messages or earlier Candidacies.
 */
export function sightOf(role: ViewerRole, input: { readonly identityRevealed: boolean; readonly scorecardSubmitted?: boolean }): Sight {
  if (role === 'recruiter') {
    return { name: true, contacts: true, cv: true, profile: true, tags: true, closeReason: true, closeNote: true, teamNotes: true, recruiterNotes: true, messages: true, history: true };
  }
  const revealed = input.identityRevealed;
  const nothing = { contacts: false, tags: false, closeNote: false, recruiterNotes: false, messages: false, history: false };
  if (role === 'hiring_manager') return { ...nothing, name: revealed, cv: revealed, profile: true, closeReason: true, teamNotes: true };
  return { ...nothing, name: revealed, cv: revealed, profile: true, closeReason: false, teamNotes: input.scorecardSubmitted ?? false };
}

/** Whether a viewer in a role may write a note of a visibility: `recruiters` notes are the recruiters' own. */
export function mayWriteNote(role: ViewerRole, visibility: NoteVisibility): boolean {
  return visibility === 'team' || role === 'recruiter';
}

/** The simplified status a candidate sees of their own Candidacy: the stage kind, never a reason. */
export type OwnStatus = 'in_process' | 'offer' | 'hired' | 'closed';

export function ownStatus(state: CandidacyState, outcome: CloseOutcome | null, kind: StageKind | null): OwnStatus {
  if (state === 'closed') return outcome === 'hired' ? 'hired' : 'closed';
  return kind === 'offer' ? 'offer' : 'in_process';
}
