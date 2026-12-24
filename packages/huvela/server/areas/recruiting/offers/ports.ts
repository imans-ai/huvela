import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { OfferTerms } from './terms';

export interface HandoverInput {
  readonly offerId: Id;
  readonly revision: number;
  readonly personId: Id;
  readonly candidacyId: Id;
  readonly openingId: Id;
  readonly requisitionId: Id;
  readonly slotId: Id;
  readonly terms: OfferTerms;
  readonly hiringManagerPersonId: Id | null;
  readonly documentIds: readonly Id[];
}

export interface OfferTarget {
  readonly relationshipId: Id;
  readonly caseId: Id | null;
}

export interface OfferHandover {
  start(ctx: CommandContext, input: HandoverInput): Promise<OfferTarget>;
  amend(ctx: CommandContext, input: HandoverInput & OfferTarget): Promise<OfferTarget>;
  cancel(ctx: CommandContext, input: OfferTarget & { offerId: Id; reason: string }): Promise<OfferTarget>;
}

let implementation: OfferHandover | undefined;

/** Installs the transactional adapter at composition. Tests can restore the preceding adapter. */
export function registerOfferHandover(port: OfferHandover): () => void {
  const previous = implementation;
  implementation = port;
  return () => {
    if (implementation === port) implementation = previous;
  };
}

export const registeredOfferHandover = (): OfferHandover | undefined => implementation;
