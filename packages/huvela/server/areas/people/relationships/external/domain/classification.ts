/**
 * The Classification Review (ADR 0014 item 4): a confidential, human assessment of whether a
 * contractor or an external worker shows signs of disguised employment. Pure.
 *
 * The questions are a **documented default awaiting specialist validation**: they follow the
 * elements of an employment relationship (CLT arts. 2, 3, 9 and 442-B: personal service,
 * non-occasional work, pay, subordination, integration into the
 * organisation). They are not legal advice. The product never
 * concludes anything from the answers: the reviewer records a conclusion in their own words and an
 * outcome they chose.
 */
import { LocalDate } from '../../../../../kernel/time';

/** The version of the question set a review was answered against; raised whenever a question changes. */
export const QUESTION_SET_VERSION = 'default-2026.11';

export interface ClassificationQuestion {
  /** Stable code; copy at `huvela.people.relationships_external.review.questions.<code>`. */
  readonly code: string;
  /** The element of an employment relationship the question is an indicator of. */
  readonly element: 'personal_service' | 'continuity' | 'pay' | 'subordination' | 'integration';
}

/** The default questions. Each answered `yes` is an indicator for the reviewer, never a score. */
export const CLASSIFICATION_QUESTIONS: readonly ClassificationQuestion[] = [
  { code: 'cannot_be_substituted', element: 'personal_service' },
  { code: 'works_continuously', element: 'continuity' },
  { code: 'fixed_monthly_pay', element: 'pay' },
  { code: 'paid_for_time_not_deliverables', element: 'pay' },
  { code: 'takes_orders_on_how_and_when', element: 'subordination' },
  { code: 'schedule_set_or_controlled', element: 'subordination' },
  { code: 'reports_to_a_manager', element: 'subordination' },
  { code: 'same_tasks_as_employees', element: 'integration' },
  { code: 'core_activity_of_the_entity', element: 'integration' },
  { code: 'uses_entity_tools_and_identity', element: 'integration' },
  { code: 'operational_exclusivity', element: 'integration' },
];

export const ANSWERS = ['yes', 'no', 'unknown'] as const;
export type Answer = (typeof ANSWERS)[number];

/** One answer, with the reviewer's note (the facts behind it). */
export interface ClassificationAnswer {
  readonly answer: Answer;
  readonly note: string | null;
}

export type ClassificationAnswers = Readonly<Record<string, ClassificationAnswer>>;

/** What the reviewer concluded. Chosen by a person; never computed. */
export const REVIEW_OUTCOMES = ['no_action', 'adjust_engagement', 'refer_to_specialist', 'end_or_reclassify'] as const;
export type ReviewOutcome = (typeof REVIEW_OUTCOMES)[number];

export const REVIEW_STATES = ['open', 'concluded'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

const NOTE_MAX = 2000;

/**
 * The answers as stored: only known question codes, answers from the closed list, notes trimmed.
 * Returns the codes that were refused so the form can mark them.
 */
export function cleanAnswers(raw: Readonly<Record<string, { answer?: unknown; note?: unknown } | undefined>>): { answers: Record<string, ClassificationAnswer>; refused: string[] } {
  const answers: Record<string, ClassificationAnswer> = {};
  const refused: string[] = [];
  const known = new Set(CLASSIFICATION_QUESTIONS.map(question => question.code));
  for (const [code, value] of Object.entries(raw)) {
    if (!known.has(code) || !value || !(ANSWERS as readonly unknown[]).includes(value.answer)) {
      refused.push(code);
      continue;
    }
    const note = typeof value.note === 'string' ? value.note.trim().slice(0, NOTE_MAX) : '';
    answers[code] = { answer: value.answer as Answer, note: note.length > 0 ? note : null };
  }
  return { answers, refused };
}

/** The questions not answered yet: a review is concluded only when every question has an answer. */
export function unanswered(answers: ClassificationAnswers): string[] {
  return CLASSIFICATION_QUESTIONS.map(question => question.code).filter(code => answers[code] === undefined);
}

/** How many answers are `yes`: shown to the reviewer as a count, never turned into a conclusion. */
export const indicatorsPresent = (answers: ClassificationAnswers): number => Object.values(answers).filter(item => item.answer === 'yes').length;

/** The default time until the next review, when the reviewer sets none: one year. */
export const DEFAULT_REVIEW_MONTHS = 12;

/** How far ahead the worklist of reviews due looks. */
export const REVIEW_DUE_LEAD_DAYS = 30;

/** The next review date a conclusion records: the reviewer's, which may not lie before the review; default a year after. */
export function nextReviewOn(reviewedOn: LocalDate, chosen: LocalDate | null): LocalDate | 'before_review' {
  if (chosen === null) return LocalDate.addMonths(reviewedOn, DEFAULT_REVIEW_MONTHS);
  return LocalDate.compare(chosen, reviewedOn) <= 0 ? 'before_review' : chosen;
}

/**
 * Whether a non-employee relationship is due a review on a date: it has none concluded, or its
 * latest conclusion's next review date is within the lead time. An open review counts as due.
 */
export function reviewDue(latest: { readonly state: ReviewState; readonly nextReviewOn: LocalDate | null } | null, today: LocalDate, leadDays = REVIEW_DUE_LEAD_DAYS): boolean {
  if (latest === null || latest.state === 'open' || latest.nextReviewOn === null) return true;
  return LocalDate.compare(latest.nextReviewOn, LocalDate.addDays(today, leadDays)) <= 0;
}
