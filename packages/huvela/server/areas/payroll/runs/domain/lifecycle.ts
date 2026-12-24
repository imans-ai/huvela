/**
 * The Payroll Run lifecycle as pure rules (ADR 0052). No I/O.
 *
 * `open → in_review → approved → handed_off → result_received → result_accepted → closed`, plus
 * `cancelled`. A refusal by the processor opens revision n+1 in `open`. Publication of Pay
 * Statements and payment evidence are independent facts, not states: closing a run is refused until
 * the result is accepted and each of them is complete or waived with a reason ("evidence waived",
 * never "paid").
 */
export const RUN_STATES = ['open', 'in_review', 'approved', 'handed_off', 'result_received', 'result_accepted', 'closed', 'cancelled'] as const;
export type RunState = (typeof RUN_STATES)[number];

export const PUBLICATION_STATES = ['not_started', 'partial', 'complete', 'waived'] as const;
export type PublicationState = (typeof PUBLICATION_STATES)[number];

export const PAYMENT_STATES = ['unknown', 'partial', 'confirmed', 'waived'] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];

/** Whether a run's statutory payment deadline is a date, a rule the pack leaves unsettled, or nothing. */
export const DEADLINE_STATES = ['known', 'unconfirmed', 'none'] as const;
export type DeadlineState = (typeof DEADLINE_STATES)[number];

/** What a preparer did to a revision: whoever did any of these cannot decide its approval. */
export const PREPARER_ACTS = ['opened', 'refreshed', 'entry_added', 'entry_removed', 'finding_waived', 'submitted'] as const;
export type PreparerAct = (typeof PREPARER_ACTS)[number];

/**
 * The acts that make someone a preparer of a revision: adding or removing an entry, waiving a
 * finding, submitting. Opening and refreshing are recorded but prepare nothing.
 */
export const EXCLUDING_ACTS: readonly PreparerAct[] = ['entry_added', 'entry_removed', 'finding_waived', 'submitted'];

/** The moves a command may make, by the state it starts from. */
const MOVES: Readonly<Record<RunState, readonly RunState[]>> = {
  open: ['in_review', 'cancelled'],
  in_review: ['open', 'approved', 'in_review', 'cancelled'],
  approved: ['handed_off', 'open', 'cancelled'],
  handed_off: ['result_received', 'open'],
  result_received: ['result_accepted', 'result_received'],
  result_accepted: ['closed', 'result_received'],
  closed: [],
  cancelled: [],
};

export const canMove = (from: RunState, to: RunState): boolean => MOVES[from].includes(to);

/** States in which inputs may still change (entries, refresh, waivers before submission). */
export const isOpenForInputs = (state: RunState): boolean => state === 'open';

/** States that hold an approved, locked Input Set. */
export const holdsFrozenSet = (state: RunState): boolean => ['approved', 'handed_off', 'result_received', 'result_accepted', 'closed'].includes(state);

/** Whether the run may close: the result accepted, publication and payment complete or waived. */
export function closeBlockers(input: { state: RunState; publication: PublicationState; payment: PaymentState }): string[] {
  const out: string[] = [];
  if (input.state !== 'result_accepted') out.push('result_not_accepted');
  if (input.publication !== 'complete' && input.publication !== 'waived') out.push('publication_incomplete');
  if (input.payment !== 'confirmed' && input.payment !== 'waived') out.push('payment_unconfirmed');
  return out;
}

/** A stable JSON rendering (sorted keys), the basis of every content hash. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => (
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item
  ));
}
