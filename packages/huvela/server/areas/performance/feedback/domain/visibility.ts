/**
 * The rules of Feedback that do not need the database: who reads an item as of the read, what each
 * reader is shown, the edit lock, the text of each framework, and the states of a Feedback Request
 * as of a day. Pure; the group's commands and reads apply them.
 *
 * - **Visibility as of the read.** The author and the recipient read their item; the recipient's
 *   manager reads it only when its visibility is `recipient_and_manager` and they manage the
 *   recipient relationship on the day of the read (a former manager reads nothing, a new one reads
 *   what the visibility gives). A withdrawn item is read by nobody. A redacted one is a stub
 *   without text.
 * - **The edit lock.** The author may edit a sent item until its recipient first opens it; after
 *   that only withdrawal is left. An item is "opened" when the recipient opens it, not when a list
 *   is loaded: until then the recipient's list shows that it arrived, without its text.
 * - **Requests.** An invitation still pending after its due date reads `expired`; a request is open
 *   while one of its invitations is pending.
 */
import type { Id } from '../../../../kernel/ids';
import { type Instant, LocalDate } from '../../../../kernel/time';

export const FEEDBACK_FRAMEWORKS = ['none', 'sbi', 'start_stop_continue'] as const;
export type FeedbackFramework = (typeof FEEDBACK_FRAMEWORKS)[number];

/** The parts of each framework's text, in the order the composer asks them. */
export const FRAMEWORK_PARTS: Readonly<Record<FeedbackFramework, readonly string[]>> = {
  none: ['text'],
  sbi: ['situation', 'behaviour', 'impact'],
  start_stop_continue: ['start', 'stop', 'continue'],
};

export const FEEDBACK_VISIBILITIES = ['recipient', 'recipient_and_manager'] as const;
export type FeedbackVisibility = (typeof FEEDBACK_VISIBILITIES)[number];

export const FEEDBACK_STATES = ['sent', 'withdrawn', 'redacted'] as const;
export type FeedbackState = (typeof FEEDBACK_STATES)[number];

export const ASKED_AS = ['self', 'manager'] as const;
export type AskedAs = (typeof ASKED_AS)[number];

export const REQUEST_STATES = ['open', 'closed'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

export const INVITATION_STATES = ['pending', 'answered', 'declined', 'expired'] as const;
export type InvitationState = (typeof INVITATION_STATES)[number];

export const REPORT_REASONS = ['abusive', 'not_about_work', 'personal_data', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATES = ['open', 'decided'] as const;
export type ReportState = (typeof REPORT_STATES)[number];

export const MODERATION_OUTCOMES = ['dismissed', 'redacted', 'withdrawn'] as const;
export type ModerationOutcome = (typeof MODERATION_OUTCOMES)[number];

/** The text of a Feedback: one entry per part of its framework that was filled. */
export type FeedbackBody = Readonly<Record<string, string>>;

/** The longest part of a Feedback's text. */
export const PART_MAX = 2000;
/** The longest prompt of a Feedback Request, decline reason and report note. */
export const PROMPT_MAX = 1000;
export const NOTE_MAX = 500;
/** A Feedback Request is due this many days after it was made unless the asker chose a date. */
export const DEFAULT_DUE_DAYS = 14;
/** At most this many invitees per request. */
export const MAX_INVITEES = 10;
/** A withdrawn item is kept restricted this many days, then proposed for disposal. */
export const WITHDRAWN_DAYS = 90;

/** How a Feedback is read: by its author, its recipient, or the recipient's manager. */
export type FeedbackReader = 'author' | 'recipient' | 'manager';

export interface VisibilityFacts {
  readonly state: FeedbackState;
  readonly visibility: FeedbackVisibility;
  readonly authorPersonId: Id;
  readonly recipientPersonId: Id;
}

export interface Viewer {
  /** The viewer's Person; `null` when the viewer is linked to none. */
  readonly personId: Id | null;
  /** Whether the viewer manages the item's recipient relationship on the day of the read. */
  readonly managesRecipient: boolean;
}

/** How the viewer reads the item today, or `null` when they do not. */
export function readerOf(item: VisibilityFacts, viewer: Viewer): FeedbackReader | null {
  if (item.state === 'withdrawn' || viewer.personId === null) return null;
  if (viewer.personId === item.recipientPersonId) return 'recipient';
  if (viewer.personId === item.authorPersonId) return 'author';
  if (item.visibility === 'recipient_and_manager' && viewer.managesRecipient) return 'manager';
  return null;
}

export interface LockFacts {
  readonly state: FeedbackState;
  readonly firstOpenedAt: Instant | null;
}

/** Whether the author may still edit the item: sent and not yet opened by its recipient. */
export function editable(item: LockFacts): boolean {
  return item.state === 'sent' && item.firstOpenedAt === null;
}

/** Whether the reader is shown the item's text: never once redacted, and the recipient only once they opened it. */
export function showsBody(reader: FeedbackReader, item: LockFacts): boolean {
  if (item.state !== 'sent') return false;
  return reader !== 'recipient' || item.firstOpenedAt !== null;
}

/** The default visibility of an answer: the recipient's alone when the subject asked, with their manager when the manager did. */
export function answerVisibility(askedAs: AskedAs): FeedbackVisibility {
  return askedAs === 'manager' ? 'recipient_and_manager' : 'recipient';
}

export type BodyCheck
  = | { readonly body: FeedbackBody }
    | { readonly problem: { readonly rule: 'body_required' | 'part_too_long' | 'unknown_part'; readonly field: readonly string[] } };

/**
 * The text of a framework as stored: its parts trimmed, empty ones dropped, at least one part
 * filled (for `sbi`, the behaviour), none longer than `PART_MAX` and no part of another framework.
 */
export function checkBody(framework: FeedbackFramework, parts: Readonly<Record<string, string | null | undefined>>): BodyCheck {
  const allowed = FRAMEWORK_PARTS[framework];
  const body: Record<string, string> = {};
  for (const [part, value] of Object.entries(parts)) {
    if (!allowed.includes(part)) return { problem: { rule: 'unknown_part', field: ['body', part] } };
    const text = typeof value === 'string' ? value.trim() : '';
    if (text.length > PART_MAX) return { problem: { rule: 'part_too_long', field: ['body', part] } };
    if (text.length > 0) body[part] = text;
  }
  const required = framework === 'sbi' ? 'behaviour' : allowed[0]!;
  if (framework === 'sbi' ? !body[required] : Object.keys(body).length === 0) return { problem: { rule: 'body_required', field: ['body', required] } };
  return { body };
}

/** An invitation as of a day: one still pending after its due date is `expired`. */
export function invitationStateOn(state: InvitationState, dueOn: LocalDate, on: LocalDate): InvitationState {
  return state === 'pending' && LocalDate.compare(on, dueOn) > 0 ? 'expired' : state;
}

/** A request as of a day: open while one of its invitations is pending. */
export function requestStateOn(invitations: readonly InvitationState[], dueOn: LocalDate, on: LocalDate): RequestState {
  return invitations.some(state => invitationStateOn(state, dueOn, on) === 'pending') ? 'open' : 'closed';
}
