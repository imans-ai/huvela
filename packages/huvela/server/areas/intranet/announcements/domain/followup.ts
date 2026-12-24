/**
 * The Read Confirmation's pure rules (ADR 0142). No I/O:
 * the group's commands and reads gather the facts and these decide.
 *
 * - `followUpState`: the one state the Follow-up List shows for an addressed Person, with its
 *   qualifier. The states are only these: not opened yet, opened and not confirmed, pending (the
 *   split withheld), confirmed, told in person, not applicable. Never a date, an age or an order.
 * - `detailShown`: whether the "opened, not confirmed" split may be shown for one person on one
 *   announcement: stamped on the request at publication, allowed now by the Organization and every
 *   Legal Entity the person is addressed through, not forced off by a pack, ten people addressed
 *   or more, and the announcement not expired.
 * - `confirmationRefusal`: a confirmation-required announcement addressed to fewer than three
 *   people, or on a Representatives' Board, is refused.
 * - `followUpPaused`, `reminderDays`: deadlines in the reader's business days, paused while the
 *   person is away and for two business days after the return.
 */
import { LocalDate } from '../../../../kernel/time';

/** The terminal and open states of a Read Confirmation Request. `superseded`: a material edit asked again. */
export const REQUEST_STATES = ['pending', 'confirmed', 'not_applicable', 'superseded'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

/** Why a request was created: at publication, or for a person who entered the Audience before `enrol_until`. */
export const REQUEST_REASONS = ['publication', 'late_entry'] as const;
export type RequestReason = (typeof REQUEST_REASONS)[number];

/** Why a pending request closed without a confirmation. */
export const CLOSED_REASONS = ['left_audience', 'withdrawn', 'superseded'] as const;
export type ClosedReason = (typeof CLOSED_REASONS)[number];

/** How a person confirmed: personally, or at an enrolled kiosk with their Worker PIN. */
export const CONFIRMATION_METHODS = ['personal', 'kiosk'] as const;
export type ConfirmationMethod = (typeof CONFIRMATION_METHODS)[number];

/** The states of one person's Attestation: a dispute or a withdrawal stops it counting. */
export const ATTESTATION_STATES = ['standing', 'disputed', 'withdrawn'] as const;
export type AttestationState = (typeof ATTESTATION_STATES)[number];

/** Until when people who enter the Audience later are asked: the due date, or the expiry. */
export const ENROLMENTS = ['due_date', 'expiry'] as const;
export type Enrolment = (typeof ENROLMENTS)[number];

/** The states the Follow-up List shows. `pending` is the one shown when the split is withheld. */
export const FOLLOW_UP_STATES = ['not_opened', 'opened_not_confirmed', 'pending', 'confirmed', 'told_in_person', 'not_applicable'] as const;
export type FollowUpState = (typeof FOLLOW_UP_STATES)[number];

/**
 * Qualifiers that replace "not opened yet" and "opened, not confirmed" when they would mislead: the
 * person cannot open it personally, or is away (no reason shown).
 */
export const FOLLOW_UP_QUALIFIERS = ['no_sign_in', 'kiosk_only', 'paused'] as const;
export type FollowUpQualifier = (typeof FOLLOW_UP_QUALIFIERS)[number];

/** How a person can reach an announcement: personally, only at a kiosk (a Worker PIN and no sign-in), or not at all. */
export type Reach = 'personal' | 'kiosk_only' | 'no_sign_in';

/** Below this many addressed people the list never shows the opened split. */
export const DETAIL_MINIMUM = 10;

/** Below this many addressed people a confirmation-required announcement is refused. */
export const CONFIRMATION_MINIMUM = 3;

/** The default and the longest deadline, in the reader's business days. */
export const DEFAULT_DUE_DAYS = 5;
export const MAX_DUE_DAYS = 60;

/** How many business days after the return the follow-up stays paused. */
export const PAUSE_AFTER_RETURN = 2;

/** The automatic reminders: two, then the manager's list; one manual reminder by the publishing team. */
export const AUTOMATIC_REMINDERS = 2;

export interface FollowUpFacts {
  readonly request: RequestState;
  /** The request's own stamp (`open_state_shared`), from the setting at publication. */
  readonly shared: boolean;
  /** Whether the split may be shown now: see `detailShown`, without the request's stamp. */
  readonly detail: boolean;
  /** The person opened the version this request asks about, on the full view. */
  readonly opened: boolean;
  /** An Attestation about the person for this version stands. */
  readonly attested: boolean;
  readonly reach: Reach;
  readonly paused: boolean;
}

export interface FollowUpRow {
  readonly state: FollowUpState;
  readonly qualifier: FollowUpQualifier | null;
}

/** The one state shown for an addressed person, and the qualifier that replaces the split. */
export function followUpState(facts: FollowUpFacts): FollowUpRow {
  if (facts.request === 'confirmed') return { state: 'confirmed', qualifier: null };
  if (facts.request === 'not_applicable' || facts.request === 'superseded') return { state: 'not_applicable', qualifier: null };
  if (facts.attested) return { state: 'told_in_person', qualifier: null };
  const qualifier: FollowUpQualifier | null = facts.reach === 'no_sign_in' ? 'no_sign_in' : facts.reach === 'kiosk_only' ? 'kiosk_only' : facts.paused ? 'paused' : null;
  if (qualifier !== null || !(facts.shared && facts.detail)) return { state: 'pending', qualifier };
  return { state: facts.opened ? 'opened_not_confirmed' : 'not_opened', qualifier: null };
}

export interface DetailSwitch {
  /** The Organization's setting: on by default. */
  readonly organization: boolean;
  /** The settings of the Legal Entities the person is addressed through: `false` turns it off. */
  readonly legalEntities: readonly boolean[];
  /** A Country Pack of one of those Legal Entities forces it off (`intranet.conduct`). */
  readonly packForcesOff: boolean;
}

/** Whether the switch allows the split for a person now: every Legal Entity must allow it. */
export function switchAllows(input: DetailSwitch): boolean {
  return input.organization && !input.packForcesOff && input.legalEntities.every(Boolean);
}

/** Whether the split may be shown for one announcement now, apart from the person's stamp and switch. */
export function detailShown(input: { readonly addressed: number; readonly expired: boolean; readonly allowed: boolean }): boolean {
  return input.allowed && !input.expired && input.addressed >= DETAIL_MINIMUM;
}

export type ConfirmationRefusal = 'fewer_than_three' | 'not_on_board';

/** Why a confirmation-required announcement may not publish, or `null`. */
export function confirmationRefusal(input: { readonly addressed: number; readonly spaceKind: string }): ConfirmationRefusal | null {
  if (input.spaceKind === 'representatives_board') return 'not_on_board';
  if (input.addressed < CONFIRMATION_MINIMUM) return 'fewer_than_three';
  return null;
}

/**
 * Whether the follow-up of a person is paused today: while away, and until two business days after
 * the last day away. `resumeOn` is that last day plus two business days in the reader's calendar,
 * `null` when the person was not away lately.
 */
export function followUpPaused(input: { readonly today: LocalDate; readonly awayToday: boolean; readonly resumeOn: LocalDate | null }): boolean {
  if (input.awayToday) return true;
  return input.resumeOn !== null && input.today <= input.resumeOn;
}

/**
 * The business-day offsets of the automatic reminders from the publication: half-way, then on the
 * due date. A one-day deadline reminds once, on the due date.
 */
export function reminderDays(dueDays: number): readonly number[] {
  const half = Math.floor(dueDays / 2);
  return half >= 1 && half < dueDays ? [half, dueDays] : [dueDays];
}

/**
 * `days` weekdays after `from`, not counting `from`: the deadline when the reader's calendar cannot
 * be read (no place of work known, or a stale holiday dataset). Holidays are then not skipped.
 */
export function addWeekdays(from: LocalDate, days: number): LocalDate {
  let date = from;
  let left = days;
  while (left > 0) {
    date = LocalDate.addDays(date, 1);
    if (LocalDate.dayOfWeek(date) <= 5) left -= 1;
  }
  return date;
}
