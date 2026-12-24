/**
 * The life of a Personal Data Change Request. Pure.
 *
 * ```
 * draft → submitted → returned → submitted …
 *               ↘ applied | rejected | withdrawn
 * ```
 *
 * A request is submitted for a decision; the decider applies it (its effect is the change, written
 * as if HR had made it), rejects it or returns it to the requester, who may change it and submit it
 * again. The requester may withdraw it while it is not decided. `applied`, `rejected` and
 * `withdrawn` are final.
 */

export const REQUEST_STATES = ['draft', 'submitted', 'returned', 'applied', 'rejected', 'withdrawn'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

export const REQUEST_EVENTS = ['submit', 'return', 'apply', 'reject', 'withdraw'] as const;
export type RequestEvent = (typeof REQUEST_EVENTS)[number];

/** `change`: the fact changed on a date; `correction`: what was recorded was wrong. */
export const CHANGE_KINDS = ['change', 'correction'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

const TRANSITIONS: Readonly<Record<RequestState, Partial<Record<RequestEvent, RequestState>>>> = {
  draft: { submit: 'submitted', withdraw: 'withdrawn' },
  submitted: { return: 'returned', apply: 'applied', reject: 'rejected', withdraw: 'withdrawn' },
  returned: { submit: 'submitted', withdraw: 'withdrawn' },
  applied: {},
  rejected: {},
  withdrawn: {},
};

/** The state after an event, or `null` when the event is not allowed in that state. */
export function nextState(state: RequestState, event: RequestEvent): RequestState | null {
  return TRANSITIONS[state][event] ?? null;
}

/** Whether a request is still waiting on someone: a decision or the requester. */
export const isOpen = (state: RequestState): boolean => state === 'draft' || state === 'submitted' || state === 'returned';

/** Whether the requester may change the request's values and submit it (again). */
export const isEditable = (state: RequestState): boolean => state === 'draft' || state === 'returned';
