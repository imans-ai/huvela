/**
 * The vocabulary of the `recognition` area (ADR 0132). Pure.
 */

/** What the author asks for: `public` (the wall, when every recipient allows it) or `private` (author and recipients only). */
export const REQUESTED_AUDIENCES = ['public', 'private'] as const;
export type RequestedAudience = (typeof REQUESTED_AUDIENCES)[number];

/** A Recognition's own state: `withdrawn` by its author, `hidden_by_moderator` with a reason. */
export const RECOGNITION_STATES = ['active', 'withdrawn', 'hidden_by_moderator'] as const;
export type RecognitionState = (typeof RECOGNITION_STATES)[number];

/**
 * A recipient's part:
 * - `allowed`: they let it be public (their preference is `publicly`, or they answered yes);
 * - `pending`: their preference is `ask_me_first` and they have not answered yet (an Inbox item);
 * - `private`: kept between author and recipients (their preference, their answer, or the author's request);
 * - `hidden`: they removed it, which removes it everywhere;
 * - `awaiting_recipient`: they have no Host User yet; never public, and nobody else is sent the text.
 */
export const PART_STATES = ['pending', 'allowed', 'private', 'hidden', 'awaiting_recipient'] as const;
export type PartState = (typeof PART_STATES)[number];

/** "Show recognitions I receive". */
export const PREFERENCES = ['publicly', 'ask_me_first', 'only_to_me'] as const;
export type Preference = (typeof PREFERENCES)[number];

/** How a person's work anniversary is shown: with the number of years, without it, or not at all. */
export const ANNIVERSARY_DISPLAYS = ['shown', 'hidden_number', 'off'] as const;
export type AnniversaryDisplay = (typeof ANNIVERSARY_DISPLAYS)[number];

/** Whose Celebrations a person sees: their unit's, their Establishment's or the Organization's. */
export const CELEBRATION_SCOPES = ['unit', 'establishment', 'organization'] as const;
export type CelebrationScope = (typeof CELEBRATION_SCOPES)[number];

export const REPORT_REASONS = ['offensive', 'private_information', 'not_a_recognition', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATES = ['open', 'decided'] as const;
export type ReportState = (typeof REPORT_STATES)[number];

export const REPORT_DECISIONS = ['hidden', 'kept'] as const;
export type ReportDecision = (typeof REPORT_DECISIONS)[number];

export const MESSAGE_MIN = 20;
export const MESSAGE_MAX = 500;
export const MAX_RECIPIENTS = 10;
export const NOTE_MAX = 500;

/** The shipped settings. */
export const DEFAULT_SETTINGS = {
  wallOn: true,
  defaultPreference: 'publicly' as Preference,
  allowance: 10,
  celebrationScope: 'establishment' as CelebrationScope,
} as const;

export const ALLOWANCE_MIN = 1;
export const ALLOWANCE_MAX = 50;
/** At most this many Recognitions from one author to the same person in a calendar month. */
export const SAME_PERSON_CAP = 2;

/** The moderation target: a report is decided within 72 hours. */
export const MODERATION_TARGET_HOURS = 72;
/** Days the message of a removed Recognition is kept before disposal. */
export const REMOVED_TEXT_DAYS = 90;
