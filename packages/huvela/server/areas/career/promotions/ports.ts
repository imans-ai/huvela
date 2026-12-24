/**
 * Ports declared by operation group `promotions` of the `career` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { AuthorizedPayload } from '../../people';

export interface PromotionSubject { relationshipId: Id; targetJobId: Id; date: LocalDate }

export interface CareerPayProposal {
  check(ctx: CommandContext, input: PromotionSubject & { proposal: unknown }): Promise<{ pay: AuthorizedPayload['changes'][string] }>;
  approvedBy(ctx: OperationContext, input: { legalEntityId: Id; relationshipId: Id; personIds: readonly Id[] }): Promise<boolean>;
}
export interface PromotionResults {
  check(ctx: OperationContext, input: PromotionSubject & { minimum: string }): Promise<{ state: 'met' | 'not_met' | 'not_shown' | 'unknown'; resultId?: Id; contested?: true }>;
  recordUse(ctx: CommandContext, input: { findingId: Id; resultId: Id }): Promise<void>;
}

let pay: CareerPayProposal | undefined;
let results: PromotionResults | undefined;
export function registerCareerPayProposal(adapter: CareerPayProposal): () => void {
  const previous = pay;
  pay = adapter;
  return () => {
    if (pay === adapter) pay = previous;
  };
}
export function registerPromotionResults(adapter: PromotionResults): () => void {
  const previous = results;
  results = adapter;
  return () => {
    if (results === adapter) results = previous;
  };
}
export const careerPayProposal = () => pay;
export const promotionResults = () => results;
