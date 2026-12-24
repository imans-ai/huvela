/**
 * Ports declared by operation group `eligibility` of the `career` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { EligibilityFacts, RuleKind } from './domain/rules';

export interface EligibilityPosting {
  readonly legalEntityId: Id;
  readonly relationshipIds: readonly Id[];
  readonly relaxedRules?: readonly RuleKind[];
}

export interface EligibilitySource {
  posting(ctx: OperationContext, versionId: Id): Promise<EligibilityPosting | null>;
  employment(ctx: OperationContext, relationshipId: Id, date: LocalDate): Promise<Pick<EligibilityFacts, 'jobFrom' | 'trialOver' | 'underNotice'>>;
}

let source: EligibilitySource | undefined;
export function registerEligibilitySource(adapter: EligibilitySource): () => void {
  const previous = source;
  source = adapter;
  return () => {
    if (source === adapter) source = previous;
  };
}

export function eligibilitySource(): EligibilitySource | undefined {
  return source;
}
