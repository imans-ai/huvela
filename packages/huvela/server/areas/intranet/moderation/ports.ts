/**
 * Ports declared by operation group `moderation` of the `intranet` area. Re-exported by the area's
 * `ports.ts`.
 *
 * - The ethics channel's intake: `governance` owns the channel and offers
 *   `referToEthics`; the composition root wires it here, since this area imports only `people`,
 *   `org` and the kernel. A hand-over passes the case as its record and the reporter's identity
 *   only when the reporter agreed. While no intake is registered, or the channel is not receiving,
 *   a hand-over is refused and the screens show the channel's address when there is one.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';

export interface EthicsChannelState {
  /** The channel takes referrals now. */
  readonly receiving: boolean;
  /** Where a person reports, to show; `null` when not configured. */
  readonly address: string | null;
}

export interface EthicsIntake {
  status(ctx: OperationContext, input: { readonly legalEntityId: Id }): Promise<EthicsChannelState>;
  refer(ctx: CommandContext, input: {
    readonly ref: { readonly kind: string; readonly id: Id };
    readonly shareReporter: boolean;
    readonly reporterPersonId: Id | null;
  }): Promise<{ readonly referralId: Id }>;
}

let intake: EthicsIntake | null = null;

/**
 * Registers the ethics channel's intake, from the composition root (or a test's fake; `null` stands
 * for an absent provider); returns the undo, which restores the one before.
 */
export function registerEthicsIntake(implementation: EthicsIntake | null): () => void {
  const previous = intake;
  intake = implementation;
  return () => {
    if (intake === implementation) intake = previous;
  };
}

/** The registered intake, or `null` while governance's is absent. */
export const ethicsIntake = (): EthicsIntake | null => intake;
