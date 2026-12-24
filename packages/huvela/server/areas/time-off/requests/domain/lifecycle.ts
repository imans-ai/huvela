/**
 * The Time Off Request's lifecycle, as pure rules: the states, which transitions a command may
 * make, and what a request "is" on a date once approved (scheduled, in progress, taken), which is
 * derived from its periods and never stored.
 *
 * `draft → pending → approved | rejected | withdrawn`, `pending → returned → pending`, and an
 * approved request may be `cancelled` before it starts. A rejected request is final: the screen
 * offers to copy it into a new one. A notice of a protected type has no Approval Case: it is
 * recorded (`approved`, fulfilment `done`) the moment it is given and HR confirms the Absence.
 */
import { LocalDate } from '../../../../kernel/time';

export const REQUEST_STATES = ['draft', 'pending', 'returned', 'approved', 'rejected', 'withdrawn', 'cancelled'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

/**
 * The requests commands write `request` and `notice`, `../changes` writes `amendment` and
 * `cancellation`; nothing writes `proposal`: a vacation proposal is a `programming` record.
 */
export const REQUEST_KINDS = ['request', 'notice', 'proposal', 'amendment', 'cancellation'] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

export const FULFILMENTS = ['done', 'awaiting_programming', 'awaiting_acceptance'] as const;
export type Fulfilment = (typeof FULFILMENTS)[number];

export const REQUESTERS = ['self', 'manager', 'hr'] as const;
export type Requester = (typeof REQUESTERS)[number];

export type Action = 'edit' | 'submit' | 'withdraw' | 'cancel';

const ALLOWED: Readonly<Record<Action, readonly RequestState[]>> = {
  edit: ['draft', 'returned'],
  submit: ['draft', 'returned'],
  withdraw: ['draft', 'pending', 'returned'],
  cancel: ['approved'],
};

/** Whether an action may be taken on a request in a state. */
export function may(action: Action, state: RequestState): boolean {
  return ALLOWED[action].includes(state);
}

/** What an approved request is on a date; other states are themselves. */
export type Phase = 'scheduled' | 'in_progress' | 'taken';

export function phaseOf(periods: readonly { startsOn: LocalDate; endsOn: LocalDate }[], on: LocalDate): Phase | null {
  if (periods.length === 0) return null;
  const first = periods.map(period => period.startsOn).reduce((a, b) => LocalDate.min(a, b));
  const last = periods.map(period => period.endsOn).reduce((a, b) => LocalDate.max(a, b));
  if (LocalDate.compare(on, first) < 0) return 'scheduled';
  if (LocalDate.compare(on, last) > 0) return 'taken';
  return 'in_progress';
}

/** Whether an approved request can still be cancelled by its requester: nothing of it has started. */
export function cancellableOn(periods: readonly { startsOn: LocalDate }[], on: LocalDate): boolean {
  return periods.length > 0 && periods.every(period => LocalDate.compare(on, period.startsOn) < 0);
}

/** Whether the approval outcome moves a request, given its state and the revision decided. */
export function outcomeApplies(state: RequestState, revision: number, decidedRevision: string): boolean {
  return state === 'pending' && String(revision) === decidedRevision;
}
