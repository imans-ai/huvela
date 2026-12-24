/**
 * The life cycle of a Service Request (ADR 0092), as pure functions: its states, what each action
 * may do from each state, and the four words My requests shows.
 *
 * | State | Entered by |
 * | --- | --- |
 * | `open` | submit; a requester's message while `waiting_requester`; resume; an approval granted |
 * | `waiting_requester` | an agent's Reply that asks for something |
 * | `on_hold` | an agent (`third_party`, `scheduled`), or an approval starting (`approval`) |
 * | `resolved` | an agent, with a closing Reply and a code |
 * | `closed` | after the reopen window (service levels) |
 * | `cancelled` | the requester before resolution; an agent with a reason |
 *
 * Assignment is a fact, not a state. A requester's message while `on_hold` keeps the state and
 * flags a new message. After `closed` and `cancelled` nobody posts.
 */

export const REQUEST_STATES = ['open', 'waiting_requester', 'on_hold', 'resolved', 'closed', 'cancelled'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

export const HOLD_REASONS = ['opinion', 'third_party', 'approval', 'scheduled'] as const;
export type HoldReason = (typeof HOLD_REASONS)[number];

/** The reasons an agent may put a request on hold by hand; `approval` and `opinion` come from their own paths. */
export const AGENT_HOLD_REASONS = ['third_party', 'scheduled'] as const satisfies readonly HoldReason[];

/** The closed set of resolution codes; `duplicate` is the duplicates path's. */
export const RESOLUTION_CODES = ['answered', 'done', 'declined', 'referred', 'duplicate'] as const;
export type ResolutionCode = (typeof RESOLUTION_CODES)[number];
export const AGENT_RESOLUTION_CODES = ['answered', 'done', 'declined', 'referred'] as const satisfies readonly ResolutionCode[];

/** How a request reached the Desk, derived from the operation (ADR 0093). */
export const REQUEST_ORIGINS = ['portal', 'counter', 'phone', 'paper', 'manager', 'kiosk'] as const;
export type RequestOrigin = (typeof REQUEST_ORIGINS)[number];

/** How an agent took a request for someone else; each is its own origin. */
export const ASSISTED_CHANNELS = ['counter', 'phone', 'paper'] as const;
export type AssistedChannel = (typeof ASSISTED_CHANNELS)[number];

export const MESSAGE_KINDS = ['reply', 'internal_note'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const AUTHOR_KINDS = ['requester', 'agent', 'system'] as const;
export type AuthorKind = (typeof AUTHOR_KINDS)[number];

export const DELIVERY_METHODS = ['in_app', 'in_person', 'phone', 'printed'] as const;
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number];
/** What an agent records by hand; `in_app` is recorded by the module when the person can sign in. */
export const RECORDED_METHODS = ['in_person', 'phone', 'printed'] as const satisfies readonly DeliveryMethod[];

export const DELIVERY_OUTCOMES = ['delivered', 'attempted'] as const;
export type DeliveryOutcome = (typeof DELIVERY_OUTCOMES)[number];

/** The facts of the request's history (ADR 0092: events are the truth). */
export const EVENT_KINDS = [
  'submitted', 'replied', 'noted', 'asked', 'requester_replied', 'held', 'resumed', 'resolved', 'cancelled', 'delivered', 'approval_started', 'approved',
  'rejected', 'assigned', 'reopened', 'closed', 'priority_changed', 'target_missed', 'transferred', 'withheld', 'duplicated', 'opinion_answered',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export type Action
  = | 'reply'
    | 'ask'
    | 'note'
    | 'requester_reply'
    | 'hold'
    | 'resume'
    | 'resolve'
    | 'cancel'
    | 'assign';

const ACTIVE: readonly RequestState[] = ['open', 'waiting_requester', 'on_hold'];

/** Whether an action is allowed from a state (and, for `resume` and `resolve`, the hold reason). */
export function may(action: Action, state: RequestState, holdReason: HoldReason | null = null): boolean {
  switch (action) {
    case 'ask':
      return ACTIVE.includes(state) && !(state === 'on_hold' && (holdReason === 'approval' || holdReason === 'opinion'));
    case 'reply':
    case 'requester_reply':
    case 'cancel':
    case 'assign':
      return ACTIVE.includes(state);
    case 'note':
      return state !== 'closed' && state !== 'cancelled';
    case 'hold':
      return state === 'open' || state === 'waiting_requester';
    case 'resume':
      return state === 'on_hold' && holdReason !== 'approval' && holdReason !== 'opinion';
    case 'resolve':
      return ACTIVE.includes(state) && !(state === 'on_hold' && (holdReason === 'approval' || holdReason === 'opinion'));
  }
}

/** The state after an action that is allowed. */
export function stateAfter(action: Action, state: RequestState): RequestState {
  switch (action) {
    case 'ask':
      return 'waiting_requester';
    case 'requester_reply':
      return state === 'waiting_requester' ? 'open' : state;
    case 'hold':
      return 'on_hold';
    case 'resume':
      return 'open';
    case 'resolve':
      return 'resolved';
    case 'cancel':
      return 'cancelled';
    default:
      return state;
  }
}

/** The four words of My requests for a state. */
export function myRequestsState(state: RequestState): 'waiting_for_you' | 'in_progress' | 'done' | 'cancelled' {
  if (state === 'waiting_requester') return 'waiting_for_you';
  if (state === 'resolved' || state === 'closed') return 'done';
  if (state === 'cancelled') return 'cancelled';
  return 'in_progress';
}

/**
 * What the requester reads of a state: "Received" while nobody has answered, "Being handled" (never
 * the hold reason), "Waiting for you", "Resolved", "Closed", "Cancelled".
 */
export type RequesterState = 'received' | 'being_handled' | 'waiting_for_you' | 'resolved' | 'closed' | 'cancelled';

export function requesterState(state: RequestState, answered: boolean): RequesterState {
  if (state === 'open') return answered ? 'being_handled' : 'received';
  if (state === 'on_hold') return 'being_handled';
  if (state === 'waiting_requester') return 'waiting_for_you';
  return state;
}

/** The longest message: plain text, 5,000 characters. */
export const MAX_BODY = 5000;

/** A message body, trimmed, or the problem. */
export function messageBody(body: unknown): { readonly body: string } | { readonly problem: 'body_required' | 'body_too_long' } {
  if (typeof body !== 'string' || body.trim() === '') return { problem: 'body_required' };
  const text = body.trim();
  if ([...text].length > MAX_BODY) return { problem: 'body_too_long' };
  return { body: text };
}

/**
 * Whether a Reply still waits in To tell (ADR 0093): it was never delivered in the app, in person or
 * by phone. A printout alone, or a failed attempt, delivers nothing.
 */
export function waitsToTell(deliveries: readonly { readonly method: DeliveryMethod; readonly outcome: DeliveryOutcome }[]): boolean {
  return !deliveries.some(item => item.outcome === 'delivered' && item.method !== 'printed');
}
