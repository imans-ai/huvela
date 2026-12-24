/**
 * The rules of a data-subject request (LGPD arts. 18 and 19), as pure functions: the rights a
 * request may name, its states and the moves between them, and where it stands against its
 * deadline.
 *
 * A request is `open` when registered, `in_progress` once anything was done to answer it (the data
 * was gathered for the person), and `closed` with an outcome and the answer given. A closed request
 * never moves again: a new request is a new protocol.
 */
import { LocalDate } from '../../../kernel/time';

/**
 * The rights of LGPD art. 18 (and their equivalents elsewhere), in the order the law lists them;
 * `consent_information` is art. 18, VIII and `automated_review` art. 20.
 */
export const REQUEST_RIGHTS = [
  'confirmation',
  'access',
  'correction',
  'anonymisation',
  'portability',
  'erasure',
  'sharing_information',
  'consent_information',
  'consent_revocation',
  'opposition',
  'automated_review',
] as const;
export type RequestRight = (typeof REQUEST_RIGHTS)[number];

/** How the request reached the Organization. */
export const REQUEST_CHANNELS = ['in_person', 'email', 'letter', 'phone', 'app', 'other'] as const;
export type RequestChannel = (typeof REQUEST_CHANNELS)[number];

export const REQUEST_STATES = ['open', 'in_progress', 'closed'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

/** How a closed request was answered. */
export const REQUEST_OUTCOMES = ['fulfilled', 'partially_fulfilled', 'refused', 'withdrawn'] as const;
export type RequestOutcome = (typeof REQUEST_OUTCOMES)[number];

/** Where a request stands today. */
export type RequestStanding = 'closed' | 'overdue' | 'due_soon' | 'on_time' | 'no_deadline';

/** A request is "due soon" this many days before its deadline (inclusive). */
export const DUE_SOON_DAYS = 3;

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: LocalDate, to: LocalDate): number => LocalDate.daysBetween(from, to);

/** Where a request stands on `today`: closed, past its deadline, close to it, inside it, or without one. */
export function requestStanding(request: { readonly state: RequestState; readonly dueOn: LocalDate | null }, today: LocalDate): RequestStanding {
  if (request.state === 'closed') return 'closed';
  if (request.dueOn === null) return 'no_deadline';
  const left = daysBetween(today, request.dueOn);
  if (left < 0) return 'overdue';
  return left <= DUE_SOON_DAYS ? 'due_soon' : 'on_time';
}

/** What may be done to a request. */
export type RequestAction = 'export' | 'close';

/** The state after `action`, or the rule that refuses it. */
export function moveRequest(state: RequestState, action: RequestAction): { readonly state: RequestState } | { readonly refused: 'request_closed' } {
  if (state === 'closed') return { refused: 'request_closed' };
  return { state: action === 'export' ? 'in_progress' : 'closed' };
}

/**
 * The deadline of a request that spans Legal Entities: the earliest of theirs, because the person
 * is owed the answer by the first controller whose deadline falls. `null` when none has a deadline.
 */
export function earliestDue(dates: readonly (LocalDate | null)[]): LocalDate | null {
  let earliest: LocalDate | null = null;
  for (const date of dates) {
    if (date !== null && (earliest === null || date < earliest)) earliest = date;
  }
  return earliest;
}

/** The rights whose answer is the person's data: it is gathered (exported) before they are answered. */
export const EXPORT_RIGHTS: readonly RequestRight[] = ['access', 'portability'];

/**
 * Why a request cannot be closed with `outcome`, or `null`: a closed request never closes again,
 * and an access or portability request is answered with the data, so it is exported before it is
 * fulfilled, even in part.
 */
export function closeRefusal(request: { readonly state: RequestState; readonly right: RequestRight; readonly exported: boolean }, outcome: RequestOutcome): 'request_closed' | 'export_required' | null {
  if (request.state === 'closed') return 'request_closed';
  const answersWithData = outcome === 'fulfilled' || outcome === 'partially_fulfilled';
  if (answersWithData && EXPORT_RIGHTS.includes(request.right) && !request.exported) return 'export_required';
  return null;
}
