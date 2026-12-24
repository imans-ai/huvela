/**
 * The vocabulary and the rules of onboarding. Pure.
 *
 * - A **Check-in** is held at a milestone, a number of days after the start date: `scheduled`,
 *   then `held` (with notes from both sides and attention points) or `skipped` with a reason. It
 *   has no score and is not a performance rating.
 * - A **Trial Review** is opened a number of days before each trial term ends (default 10): the
 *   manager (or HR) recommends `extend`, `keep` or `end`, HR decides through an Approval Case.
 *   With no decision three days before the end HR is escalated; after the end it is `lapsed` and
 *   decides nothing. Silence never decides.
 * - The **First-day Brief** is a small structured record released to the newcomer.
 */
import { LocalDate } from '../../../../kernel/time';

export const CHECK_IN_STATES = ['scheduled', 'held', 'skipped'] as const;
export type CheckInState = (typeof CHECK_IN_STATES)[number];

/** The milestones of the default template, in days after the start date: 7 and 60 optional, 30 and 90 required. */
export const DEFAULT_MILESTONES = [7, 30, 60, 90] as const;
export const MAX_MILESTONE = 365;

export const ATTENTION_STATES = ['open', 'resolved'] as const;
export type AttentionState = (typeof ATTENTION_STATES)[number];

/** Why a Check-in did not happen. */
export const SKIP_REASONS = ['absent', 'rescheduled_outside', 'not_needed', 'left'] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export const TRIAL_REVIEW_STATES = ['open', 'recommended', 'decided', 'lapsed'] as const;
export type TrialReviewState = (typeof TRIAL_REVIEW_STATES)[number];

export const TRIAL_OUTCOMES = ['extend', 'keep', 'end'] as const;
export type TrialOutcome = (typeof TRIAL_OUTCOMES)[number];

/** Days before a trial term ends that its review opens (the pack and the Organization may set more). */
export const TRIAL_REVIEW_LEAD_DAYS = 10;
/** Days before the end that HR is escalated when nothing was decided. */
export const TRIAL_ESCALATION_DAYS = 3;

/** The day a Check-in is due: the milestone counted in calendar days from the start date. */
export const checkInDue = (startDate: LocalDate, milestone: number): LocalDate => LocalDate.addDays(startDate, milestone);

export function isMilestone(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_MILESTONE;
}

/** The days a Trial Review lives by: when it opens, when HR is escalated, and the first day it has lapsed. */
export interface TrialReviewDays {
  readonly opensOn: LocalDate;
  readonly escalatesOn: LocalDate;
  readonly lapsesOn: LocalDate;
}

export function trialReviewDays(termEnd: LocalDate, leadDays = TRIAL_REVIEW_LEAD_DAYS): TrialReviewDays {
  return {
    opensOn: LocalDate.addDays(termEnd, -leadDays),
    escalatesOn: LocalDate.addDays(termEnd, -TRIAL_ESCALATION_DAYS),
    lapsesOn: LocalDate.addDays(termEnd, 1),
  };
}

/** A recommendation as the manager writes it: `extend` needs the new end, after the term's end. */
export interface Recommendation {
  readonly outcome: TrialOutcome;
  readonly extendTo: LocalDate | null;
}

export type RecommendationProblem = 'extend_to_required' | 'extend_to_after_end' | 'extend_to_not_allowed' | 'review_closed' | 'review_lapsed';

/** What stands in the way of a recommendation, or `null`. */
export function recommendationProblem(input: { state: TrialReviewState; termEnd: LocalDate; today: LocalDate; recommendation: Recommendation }): RecommendationProblem | null {
  if (input.state === 'decided') return 'review_closed';
  if (input.state === 'lapsed' || LocalDate.compare(input.today, input.termEnd) > 0) return 'review_lapsed';
  const { outcome, extendTo } = input.recommendation;
  if (outcome !== 'extend') return extendTo === null ? null : 'extend_to_not_allowed';
  if (extendTo === null) return 'extend_to_required';
  return LocalDate.compare(extendTo, input.termEnd) > 0 ? null : 'extend_to_after_end';
}

/** What the Trial Review's due work does on a day: nothing, escalate HR, or record that it lapsed. */
export function trialReviewStep(input: { state: TrialReviewState; termEnd: LocalDate; today: LocalDate; escalated: boolean }): 'none' | 'escalate' | 'lapse' {
  if (input.state === 'decided' || input.state === 'lapsed') return 'none';
  const days = trialReviewDays(input.termEnd);
  if (LocalDate.compare(input.today, days.lapsesOn) >= 0) return 'lapse';
  if (!input.escalated && LocalDate.compare(input.today, days.escalatesOn) >= 0) return 'escalate';
  return 'none';
}

/** The First-day Brief as HR or the manager writes it. */
export interface BriefInput {
  /** `HH:MM`, in `timeZone`. */
  readonly arrivalTime: string | null;
  readonly timeZone: string | null;
  readonly place: string | null;
  readonly link: string | null;
  readonly contactPersonId: string | null;
  readonly contactNote: string | null;
  readonly whatToBring: string | null;
  readonly agenda: string | null;
  readonly support: string | null;
}

export type BriefProblem = { readonly field: keyof BriefInput; readonly rule: string };

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const LIMITS: Readonly<Partial<Record<keyof BriefInput, number>>> = { place: 300, link: 500, contactNote: 300, whatToBring: 1000, agenda: 2000, support: 1000 };

/** The problems of a brief, field by field; a brief to release needs an arrival time and a place or a link. */
export function briefProblems(brief: BriefInput, options: { forRelease: boolean }): BriefProblem[] {
  const problems: BriefProblem[] = [];
  if (brief.arrivalTime !== null && !TIME.test(brief.arrivalTime)) problems.push({ field: 'arrivalTime', rule: 'brief_time' });
  if (brief.link !== null && !/^https:\/\/\S+$/.test(brief.link)) problems.push({ field: 'link', rule: 'brief_link' });
  for (const [field, max] of Object.entries(LIMITS) as [keyof BriefInput, number][]) {
    const value = brief[field];
    if (typeof value === 'string' && value.length > max) problems.push({ field, rule: 'brief_too_long' });
  }
  if (options.forRelease) {
    if (brief.arrivalTime === null) problems.push({ field: 'arrivalTime', rule: 'brief_time_required' });
    if (brief.place === null && brief.link === null) problems.push({ field: 'place', rule: 'brief_place_required' });
  }
  return problems;
}
