/**
 * Responses, pure: what a counterparty or an authority answered, and what it does to an Obligation.
 * A rejection or return reopens the work (`returned`); an acceptance with a receipt fulfils an
 * Obligation whose definition asks for one; the processor's word without a receipt is never an
 * acceptance.
 */
import type { ObligationState } from '../../register/domain/obligation';

/** `processing`: a protocol, not a receipt (a batch the authority still processes). */
export const RESPONSE_OUTCOMES = ['accepted', 'rejected', 'processing'] as const;
export type ResponseOutcome = (typeof RESPONSE_OUTCOMES)[number];

/** The Obligation's state after a response. */
export function obligationStateAfter(input: { readonly current: ObligationState; readonly outcome: ResponseOutcome; readonly receipt: string | null }): ObligationState {
  if (input.outcome === 'rejected') return 'returned';
  if (input.outcome === 'processing') return input.current === 'returned' ? 'delivered' : input.current;
  return input.receipt ? 'fulfilled' : 'delivered';
}
