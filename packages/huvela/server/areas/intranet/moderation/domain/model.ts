/**
 * The closed vocabularies and pure rules of moderation: Content Reports, moderation cases,
 * decisions and appeals, the automatic safeguards (the report threshold, the immediate hiding, the
 * word list) and the Publishing Restriction. No I/O.
 */
import { Duration } from '../../../../kernel/quantities';
import { Instant } from '../../../../kernel/time';
import { TARGET_KINDS } from '../../interactions/domain/model';

export const MODERATION_TARGET_KINDS = [...TARGET_KINDS, 'attachment'] as const;
export type ModerationTargetKind = (typeof MODERATION_TARGET_KINDS)[number];
export const ATTACHMENT_MODERATION = ['clear', 'hidden_under_review', 'removed'] as const;

/**
 * Why a person reports content. The core list; a Country Pack may add reasons later through
 * `intranet.conduct`. The ethics channel's word ("denúncia") is never used for these.
 */
export const REPORT_REASONS = ['offensive', 'harassment', 'my_image', 'private_matter', 'confidential', 'spam', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const isReportReason = (value: string): value is ReportReason => (REPORT_REASONS as readonly string[]).includes(value);

/** Reasons that hide the item at once, pending a decision, and are decided first. */
export const IMMEDIATE_REASONS: readonly ReportReason[] = ['my_image', 'private_matter'];

/** A reason after which the reporter is told about the ethics channel and a moderator may hand the case over. */
export const ETHICS_REASONS: readonly ReportReason[] = ['harassment'];

/** How many distinct reporters hide an item pending review. */
export const REPORT_THRESHOLD = 3;

export const CASE_STATES = ['open', 'decided', 'appealed', 'closed'] as const;
export type CaseState = (typeof CASE_STATES)[number];

/** Why an item is hidden before any decision: the threshold, a reason that hides at once, or the word list. */
export const HOLD_REASONS = ['threshold', 'immediate', 'word_list'] as const;
export type HoldReason = (typeof HOLD_REASONS)[number];

/** A first decision: dismiss, hide while it is reviewed, remove with a reason, or lock the comments. */
export const FIRST_OUTCOMES = ['dismiss', 'hide', 'remove', 'lock_comments'] as const;
export type FirstOutcome = (typeof FIRST_OUTCOMES)[number];

/** A decision on an appeal: the removal stands, or it is reversed. */
export const APPEAL_OUTCOMES = ['uphold', 'reverse'] as const;
export type AppealOutcome = (typeof APPEAL_OUTCOMES)[number];

export const OUTCOMES = [...FIRST_OUTCOMES, ...APPEAL_OUTCOMES] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const STAGES = ['first', 'appeal'] as const;
export type Stage = (typeof STAGES)[number];

export const REASON_MAX = 1000;
export const NOTE_MAX = 1000;

/**
 * Whether the reporters reach the threshold that hides an item pending review: three distinct
 * reporters who, when the Space spans several units, do not all belong to one. A reporter whose
 * unit is not known counts as a unit of their own.
 */
export function thresholdReached(input: { readonly reporterUnits: readonly (string | null)[]; readonly spansSeveralUnits: boolean }): boolean {
  if (input.reporterUnits.length < REPORT_THRESHOLD) return false;
  if (!input.spansSeveralUnits) return true;
  const known = input.reporterUnits.filter((unit): unit is string => unit !== null);
  const distinct = new Set(known).size + (input.reporterUnits.length - known.length);
  return distinct > 1;
}

/**
 * Whether the automatic safeguards apply to a target: never to official announcements, nor to a
 * Representatives' Board.
 */
export function safeguardsApply(input: { readonly publicationKind: string; readonly spaceKind: string }): boolean {
  return input.publicationKind !== 'announcement' && input.spaceKind !== 'representatives_board';
}

/** What a decision does to the target's moderation state, and the case's state after it. */
export interface DecisionEffect {
  /** The target's moderation state after the decision. */
  readonly moderation: 'clear' | 'hidden_under_review' | 'removed' | null;
  readonly lockComments: boolean;
  readonly state: CaseState;
}

export function effectOf(outcome: Outcome): DecisionEffect {
  switch (outcome) {
    case 'dismiss':
      return { moderation: 'clear', lockComments: false, state: 'decided' };
    case 'hide':
      return { moderation: 'hidden_under_review', lockComments: false, state: 'open' };
    case 'remove':
      return { moderation: 'removed', lockComments: false, state: 'decided' };
    case 'lock_comments':
      return { moderation: null, lockComments: true, state: 'decided' };
    case 'uphold':
      return { moderation: 'removed', lockComments: false, state: 'closed' };
    case 'reverse':
      return { moderation: 'clear', lockComments: false, state: 'closed' };
  }
}

/** The parties of a case: its author and its reporters, and those in their reporting lines. */
export interface CaseParties {
  readonly authorPersonId: string | null;
  readonly reporterPersonIds: readonly string[];
  /** The managers of the author and of every reporter, today. */
  readonly linePersonIds: readonly string[];
  /** Whoever took the first decision that removed it. */
  readonly removerPersonId: string | null;
}

export type DecisionRefusal
  = | 'case_closed'
    | 'outcome_not_for_stage'
    | 'reason_required'
    | 'party_to_case'
    | 'appeal_decider_excluded';

/**
 * The first rule a decision breaks, or `null`: a closed case takes none; an appealed case takes an
 * appeal outcome, decided by someone who is not the remover, not a reporter, not the author and not
 * in the author's or a reporter's line; any other case a first outcome, by someone who is not a
 * party. Removing, hiding and every appeal decision give a reason.
 */
export function decisionRefusal(input: { readonly state: CaseState; readonly outcome: Outcome; readonly reason: string | null; readonly decider: string | null; readonly parties: CaseParties }): DecisionRefusal | null {
  if (input.state === 'closed') return 'case_closed';
  const appeal = input.state === 'appealed';
  const allowed: readonly string[] = appeal ? APPEAL_OUTCOMES : FIRST_OUTCOMES;
  if (!allowed.includes(input.outcome)) return 'outcome_not_for_stage';
  if ((input.outcome === 'remove' || input.outcome === 'hide' || appeal) && (input.reason ?? '').trim() === '') return 'reason_required';
  const decider = input.decider;
  if (decider !== null && (decider === input.parties.authorPersonId || input.parties.reporterPersonIds.includes(decider))) return 'party_to_case';
  if (appeal && decider !== null && (decider === input.parties.removerPersonId || input.parties.linePersonIds.includes(decider))) return 'appeal_decider_excluded';
  return null;
}

export type AppealRefusal = 'not_author' | 'not_appealable' | 'already_appealed';

/** The author may appeal once, after a removal. */
export function appealRefusal(input: { readonly state: CaseState; readonly outcome: Outcome | null; readonly appealedBefore: boolean; readonly isAuthor: boolean }): AppealRefusal | null {
  if (!input.isAuthor) return 'not_author';
  if (input.appealedBefore) return 'already_appealed';
  if (input.state !== 'decided' || input.outcome !== 'remove') return 'not_appealable';
  return null;
}

/** Why a moderator restricts publishing: from a closed list, shown to the person. */
export const RESTRICTION_REASONS = ['repeated_offence', 'harassment', 'spam', 'other'] as const;
export type RestrictionReason = (typeof RESTRICTION_REASONS)[number];

/** The longest Publishing Restriction. */
export const RESTRICTION_MAX_DAYS = 30;

export const RESTRICTION_STATES = ['proposed', 'active', 'ended'] as const;
export type RestrictionState = (typeof RESTRICTION_STATES)[number];

/** Whether a restriction bars posting at `now`. */
export function restrictionBars(row: { readonly state: RestrictionState; readonly startsAt: Instant; readonly endsAt: Instant }, now: Instant): boolean {
  return row.state === 'active' && !Instant.isAfter(row.startsAt, now) && Instant.isAfter(row.endsAt, now);
}

/** The end of a restriction of `days` from `now`, refused outside 1 to 30 days. */
export function restrictionEnd(now: Instant, days: number): Instant | null {
  if (!Number.isInteger(days) || days < 1 || days > RESTRICTION_MAX_DAYS) return null;
  return Instant.plus(now, Duration.hours(days * 24));
}

/** Retention of a case: dismissed 12 months; upheld 2 years; 5 when tied to an appeal, a restriction or an ethics hand-over. */
export const CASE_RETENTION_DAYS = { dismissed: 365, upheld: 730, escalated: 1826 } as const;

export function retentionField(input: { readonly outcome: Outcome | null; readonly appealed: boolean; readonly restricted: boolean; readonly handedOver: boolean }): keyof typeof CASE_RETENTION_DAYS | null {
  if (input.appealed || input.restricted || input.handedOver) return 'escalated';
  if (input.outcome === null || input.outcome === 'hide') return null;
  if (input.outcome === 'dismiss' || input.outcome === 'reverse') return 'dismissed';
  return 'upheld';
}

/** Lower-cased, accents stripped and spaces collapsed: what the word list matches on. */
export function normaliseText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** The entries of a word list a plain text contains as whole words or phrases. */
export function wordListMatches(text: string, entries: readonly string[]): string[] {
  const haystack = ` ${normaliseText(text)} `;
  const found: string[] = [];
  for (const entry of entries) {
    const needle = normaliseText(entry);
    if (needle !== '' && haystack.includes(` ${needle} `) && !found.includes(needle)) found.push(needle);
  }
  return found;
}

export const WORD_LIST_MAX = 200;
export const WORD_MAX = 60;

/** The queue's two views: what waits for a decision, and what was decided. */
export const QUEUE_VIEWS = ['pending', 'decided'] as const;
export type QueueFilter = (typeof QUEUE_VIEWS)[number];
