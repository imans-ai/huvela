/**
 * The closed vocabulary of recruiting's evaluation (ADR 0074) and the pure rules over it: an
 * Interview's states and what may follow, who sees which scorecard of an evaluation round
 * (independence: nobody sees another evaluator's scorecard before submitting their own), when a
 * round counts as released, who holds the decision right and what the current Decision is, and the
 * Interview Kit as a questionnaire definition (ratings 1 to 4 with written anchors and "not
 * observed", a required recommendation, no weighted total).
 */
import type { Id } from '../../../../kernel/ids';
import type { MessageLocale } from '../../messages/domain/render';
import type { DecisionRight } from '../../openings/domain/model';

export const INTERVIEW_MODES = ['on_site', 'video', 'phone'] as const;
export type InterviewMode = (typeof INTERVIEW_MODES)[number];

/** An Interview is scheduled, then held, a no-show or cancelled; rescheduling keeps it scheduled. */
export const INTERVIEW_STATES = ['scheduled', 'held', 'cancelled', 'no_show'] as const;
export type InterviewState = (typeof INTERVIEW_STATES)[number];

/** Who did not show. */
export const NO_SHOW_PARTIES = ['candidate', 'interviewer'] as const;
export type NoShowParty = (typeof NO_SHOW_PARTIES)[number];

/** An interviewer of the hiring team, or a named outside attendee with no access. */
export const PARTICIPANT_ROLES = ['interviewer', 'outside'] as const;
export type ParticipantRole = (typeof PARTICIPANT_ROLES)[number];

/** An evaluation round is open until every requested scorecard is in, or the lead recruiter closes it. */
export const ROUND_STATES = ['open', 'released'] as const;
export type RoundState = (typeof ROUND_STATES)[number];

export const SCORECARD_STATES = ['requested', 'draft', 'submitted', 'waived'] as const;
export type ScorecardState = (typeof SCORECARD_STATES)[number];

/** The one required overall recommendation of a scorecard. */
export const RECOMMENDATIONS = ['strong_no', 'no', 'yes', 'strong_yes'] as const;
export type Recommendation = (typeof RECOMMENDATIONS)[number];

/** What a Decision says. */
export const DECISION_OUTCOMES = ['advance_to_offer', 'reject', 'hold'] as const;
export type DecisionOutcome = (typeof DECISION_OUTCOMES)[number];

/** Who decides on an Opening: the hiring manager (default), the lead recruiter, or both concurring. */
export { DECISION_RIGHTS, type DecisionRight } from '../../openings/domain/model';

/** The capacity a Decision was recorded in. */
export const DECIDER_ROLES = ['hiring_manager', 'lead_recruiter'] as const;
export type DeciderRole = (typeof DECIDER_ROLES)[number];

/** A question of an Interview Kit: rated 1 to 4 with written anchors, or answered in words. */
export const KIT_QUESTION_KINDS = ['rating', 'text'] as const;
export type KitQuestionKind = (typeof KIT_QUESTION_KINDS)[number];

/** The rating scale of every rated question. */
export const RATING_MIN = 1;
export const RATING_MAX = 4;

/** The items every kit carries besides its questions. */
export const RECOMMENDATION_ITEM = 'recommendation';
export const COMMENT_ITEM = 'comment';

export const MAX_KIT_QUESTIONS = 30;
export const MAX_INTERVIEWERS = 10;
export const MAX_OUTSIDE_ATTENDEES = 5;
export const MAX_EVALUATORS = 12;
export const MIN_DURATION_MINUTES = 5;
export const MAX_DURATION_MINUTES = 480;
export const MAX_TEXT = 4000;

// ---------------------------------------------------------------------------------------------
// Interviews

export interface OutcomeFacts {
  readonly state: InterviewState;
  /** Whether the Interview's start has passed. */
  readonly started: boolean;
}

export type OutcomeCheck
  = | { readonly ok: true }
    | { readonly ok: false; readonly rule: 'interview_not_scheduled' | 'interview_not_started' };

/** Held or a no-show is recorded once, on a scheduled Interview whose start has passed. */
export function outcomeCheck(facts: OutcomeFacts): OutcomeCheck {
  if (facts.state !== 'scheduled') return { ok: false, rule: 'interview_not_scheduled' };
  if (!facts.started) return { ok: false, rule: 'interview_not_started' };
  return { ok: true };
}

/** A scheduled Interview whose end has passed waits for someone to say whether it was held. */
export const awaitsOutcome = (state: InterviewState, ended: boolean): boolean => state === 'scheduled' && ended;

// ---------------------------------------------------------------------------------------------
// Independence and release

/** What a viewer sees of one scorecard: its content, only who and whether, or nothing. */
export type ScorecardSight = 'content' | 'status' | 'none';

export interface ScorecardSightFacts {
  /** The role the viewer reads the Candidacy in (a Grant reads it as a recruiter). */
  readonly role: 'recruiter' | 'hiring_manager' | 'interviewer';
  /** The scorecard is the viewer's own. */
  readonly own: boolean;
  /** The viewer was asked for a scorecard in the same round, and has submitted it. */
  readonly ownSubmitted: boolean;
  readonly released: boolean;
}

/**
 * Who sees a scorecard of a round: its evaluator always; another evaluator of the round once they
 * submitted their own; recruiters (the lead included, no exemption) who has submitted until the
 * round is released, then the content; the hiring manager nothing until the release, then the
 * content; any other interviewer nothing. The content of a scorecard not yet submitted is nobody's
 * but its evaluator's.
 */
export function scorecardSight(facts: ScorecardSightFacts): ScorecardSight {
  if (facts.own) return 'content';
  if (facts.released) return facts.ownSubmitted || facts.role !== 'interviewer' ? 'content' : 'none';
  if (facts.ownSubmitted) return 'content';
  if (facts.role === 'recruiter') return 'status';
  return 'none';
}

/** A round is released when closed, or once every requested scorecard is in or waived. */
export function roundReleased(stored: RoundState, scorecards: readonly ScorecardState[]): boolean {
  if (stored === 'released') return true;
  return scorecards.length > 0 && scorecards.every(state => state === 'submitted' || state === 'waived');
}

// --------------------------------------------------------------------------------------------- The
// Decision

/** The capacities the actor holds on the Opening, by their current team membership. */
export interface DeciderFacts {
  readonly hiringManager: boolean;
  readonly leadRecruiter: boolean;
}

/** The capacity in which the actor may record a Decision under the Opening's right, or `null`. */
export function deciderRole(right: DecisionRight, facts: DeciderFacts): DeciderRole | null {
  if ((right === 'hiring_manager' || right === 'both') && facts.hiringManager) return 'hiring_manager';
  if ((right === 'lead_recruiter' || right === 'both') && facts.leadRecruiter) return 'lead_recruiter';
  return null;
}

/** A rationale is required to advance or to reject. */
export const rationaleRequired = (outcome: DecisionOutcome): boolean => outcome !== 'hold';

export interface RecordedDecision {
  readonly outcome: DecisionOutcome;
  readonly decidedAs: DeciderRole;
  /** Order of recording; the later one of a role supersedes the earlier. */
  readonly at: string;
  readonly serial?: number;
  readonly deciderPersonId?: Id;
}

/** Where a Candidacy's decision stands: an outcome, nothing yet, or (with `both`) one side or a split. */
export type DecisionStatus
  = | { readonly state: 'decided'; readonly outcome: DecisionOutcome }
    | { readonly state: 'pending' }
    | { readonly state: 'awaiting_other'; readonly decidedAs: DeciderRole }
    | { readonly state: 'split' };

/**
 * The current Decision of a Candidacy under the Opening's right: the latest Decision of the role
 * that holds it; with `both`, the latest of each role when they concur, the side still awaited, or
 * a split when they disagree.
 */
export function decisionStatus(right: DecisionRight, decisions: readonly RecordedDecision[]): DecisionStatus {
  const latest = (role: DeciderRole) => latestDecision(decisions, role);
  if (right !== 'both') {
    const found = latest(right);
    return found ? { state: 'decided', outcome: found.outcome } : { state: 'pending' };
  }
  const manager = latest('hiring_manager');
  const lead = latest('lead_recruiter');
  if (manager && lead) return manager.outcome === lead.outcome && (!manager.deciderPersonId || manager.deciderPersonId !== lead.deciderPersonId)
    ? { state: 'decided', outcome: manager.outcome }
    : { state: 'split' };
  if (manager) return { state: 'awaiting_other', decidedAs: 'hiring_manager' };
  if (lead) return { state: 'awaiting_other', decidedAs: 'lead_recruiter' };
  return { state: 'pending' };
}

export function latestDecision(decisions: readonly RecordedDecision[], role: DeciderRole): RecordedDecision | null {
  return decisions.filter(item => item.decidedAs === role)
    .sort((a, b) => (a.serial ?? 0) - (b.serial ?? 0) || a.at.localeCompare(b.at)).at(-1) ?? null;
}

// --------------------------------------------------------------------------------------------- The
// Interview Kit as a questionnaire definition (ADR 0074)

export interface KitQuestion {
  /** A stable snake_case id, kept across versions; the answers refer to it. */
  readonly id: string;
  readonly kind: KitQuestionKind;
  readonly text: string;
  /** The written anchors of a rating, shown with it. */
  readonly anchors: string | null;
  /** A question left out of a later version: hidden, never removed (ADR 0009). */
  readonly retired: boolean;
}

export interface KitQuestionInput {
  readonly id?: string | null;
  readonly kind: KitQuestionKind;
  readonly text: string;
  readonly anchors?: string | null;
}

export type KitProblem
  = | { readonly rule: 'kit_name_required' | 'kit_questions_required' | 'kit_questions_too_many' | 'kit_needs_a_rating' }
    | { readonly rule: 'question_text_required' | 'question_text_too_long' | 'question_kind_invalid' | 'question_unknown'; readonly index: number };

const QUESTION_ID = /^q_[0-9]+$/;
const MAX_LINE = 500;

/**
 * The kit's questions after an edit: the ones sent, in order, keeping their ids (new ones take the
 * next free id), followed by every earlier question left out, retired. Refused: no name, no
 * question or more than the most, no rating, an empty or too long text, an id the kit never had.
 */
export function kitQuestions(name: string, previous: readonly KitQuestion[], input: readonly KitQuestionInput[]): { readonly questions: readonly KitQuestion[] } | KitProblem {
  if (name.trim() === '') return { rule: 'kit_name_required' };
  if (input.length === 0) return { rule: 'kit_questions_required' };
  if (input.length > MAX_KIT_QUESTIONS) return { rule: 'kit_questions_too_many' };
  if (!input.some(item => item.kind === 'rating')) return { rule: 'kit_needs_a_rating' };
  const known = new Map(previous.map(item => [item.id, item]));
  let next = Math.max(0, ...previous.map(item => Number(item.id.slice(2)))) + 1;
  const kept: KitQuestion[] = [];
  for (const [index, item] of input.entries()) {
    if (!(KIT_QUESTION_KINDS as readonly string[]).includes(item.kind)) return { rule: 'question_kind_invalid', index };
    const text = item.text.trim();
    if (text === '') return { rule: 'question_text_required', index };
    const anchors = item.anchors?.trim() || null;
    if (text.length > MAX_LINE || (anchors !== null && anchors.length > MAX_TEXT)) return { rule: 'question_text_too_long', index };
    let id: string;
    if (item.id) {
      const before = known.get(item.id);
      // A question keeps its kind: a rating cannot become text (its answers would change meaning).
      if (!before || !QUESTION_ID.test(item.id) || before.kind !== item.kind) return { rule: 'question_unknown', index };
      id = item.id;
    }
    else {
      id = `q_${next}`;
      next += 1;
    }
    kept.push({ id, kind: item.kind, text, anchors: item.kind === 'rating' ? anchors : null, retired: false });
  }
  const sent = new Set(kept.map(item => item.id));
  const retired = previous.filter(item => !sent.has(item.id)).map(item => ({ ...item, retired: true }));
  return { questions: [...kept, ...retired] };
}

type Localized = Readonly<Record<string, string>>;

/** The built-in texts of every kit, published from code in the three UI locales. */
const BUILT_IN = {
  recommendation: { 'pt-br': 'Recomendação geral', 'en': 'Overall recommendation', 'es': 'Recomendación general' },
  strong_no: { 'pt-br': 'Não, com convicção', 'en': 'Strong no', 'es': 'No, con convicción' },
  no: { 'pt-br': 'Não', 'en': 'No', 'es': 'No' },
  yes: { 'pt-br': 'Sim', 'en': 'Yes', 'es': 'Sí' },
  strong_yes: { 'pt-br': 'Sim, com convicção', 'en': 'Strong yes', 'es': 'Sí, con convicción' },
  comment: { 'pt-br': 'Comentário', 'en': 'Comment', 'es': 'Comentario' },
  minLabel: { 'pt-br': 'Abaixo do esperado', 'en': 'Below expectations', 'es': 'Por debajo de lo esperado' },
  maxLabel: { 'pt-br': 'Acima do esperado', 'en': 'Above expectations', 'es': 'Por encima de lo esperado' },
} as const satisfies Readonly<Record<string, Localized>>;

/** A customer text, in the language the kit was written in, and in that language only. */
const typed = (locale: MessageLocale, value: string): Localized => ({ [locale]: value });

/**
 * The questionnaire definition of a kit version: each rated question a 1-to-4 scale whose "not
 * applicable" is "not observed", with its anchors as help; each text question optional; then the
 * required recommendation and an optional comment. A retired question is hidden. Nothing scores
 * or totals the answers.
 */
export function kitDefinition(input: { readonly key: string; readonly name: string; readonly guidance: string | null; readonly locale: MessageLocale; readonly questions: readonly KitQuestion[] }) {
  const items = input.questions.map(question => (question.kind === 'rating'
    ? {
        id: question.id,
        type: 'scale' as const,
        text: typed(input.locale, question.text),
        ...(question.anchors ? { help: typed(input.locale, question.anchors) } : {}),
        scale: { min: RATING_MIN, max: RATING_MAX, minLabel: BUILT_IN.minLabel, maxLabel: BUILT_IN.maxLabel },
        allowNotApplicable: true,
        ...(question.retired ? { hidden: true } : {}),
      }
    : {
        id: question.id,
        type: 'text' as const,
        text: typed(input.locale, question.text),
        required: false,
        ...(question.retired ? { hidden: true } : {}),
      }));
  return {
    key: input.key,
    title: typed(input.locale, input.name),
    ...(input.guidance ? { description: typed(input.locale, input.guidance) } : {}),
    items: [
      ...items,
      {
        id: RECOMMENDATION_ITEM,
        type: 'single_choice' as const,
        text: BUILT_IN.recommendation,
        options: RECOMMENDATIONS.map(code => ({ id: code, text: BUILT_IN[code] })),
      },
      { id: COMMENT_ITEM, type: 'text' as const, text: BUILT_IN.comment, required: false },
    ],
  };
}

// --------------------------------------------------------------------------------------------- The
// calendar file

export interface CalendarFacts {
  readonly uid: string;
  readonly sequence: number;
  readonly startsAt: string;
  readonly durationMinutes: number;
  readonly cancelled: boolean;
  readonly summary: string;
  readonly location: string | null;
  readonly description: string | null;
  /** When the file is written (`DTSTAMP`). */
  readonly stamp: string;
}

/** `20261114T130000Z` from an ISO instant. */
const icsInstant = (iso: string): string => `${iso.slice(0, 19).replace(/[-:]/g, '')}Z`;

/** Escapes a text value of an iCalendar property (RFC 5545 §3.3.11). */
const icsText = (value: string): string => value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Folds a content line at 75 octets (RFC 5545 §3.1), counting characters as an approximation. */
function fold(line: string): string {
  const parts: string[] = [];
  for (let index = 0; index < line.length; index += index === 0 ? 75 : 74) parts.push(line.slice(index, index + (index === 0 ? 75 : 74)));
  return parts.join('\r\n ');
}

/**
 * The `.ics` of an Interview: one event under a stable UID whose SEQUENCE grows with every
 * reschedule or cancellation, so calendars update the event they already hold; a cancellation is
 * `METHOD:CANCEL` with `STATUS:CANCELLED`.
 */
export function calendarFile(facts: CalendarFacts): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Huvela//Recruiting//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${facts.cancelled ? 'CANCEL' : 'PUBLISH'}`,
    'BEGIN:VEVENT',
    `UID:${facts.uid}`,
    `SEQUENCE:${facts.sequence}`,
    `DTSTAMP:${icsInstant(facts.stamp)}`,
    `DTSTART:${icsInstant(facts.startsAt)}`,
    `DURATION:PT${facts.durationMinutes}M`,
    `SUMMARY:${icsText(facts.summary)}`,
    ...(facts.location ? [`LOCATION:${icsText(facts.location)}`] : []),
    ...(facts.description ? [`DESCRIPTION:${icsText(facts.description)}`] : []),
    `STATUS:${facts.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
