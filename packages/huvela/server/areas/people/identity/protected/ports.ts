/**
 * Ports declared by operation group `identity/protected` of the `people` area. Re-exported by the
 * area's `ports.ts`, the file Country Packs import.
 *
 * Occupational health is the sole authority for a Quota Assessment. Only its administrative
 * conclusion crosses this port: never the report or clinical findings.
 */
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';
import type { QuotaBasis } from './schema';

export interface QuotaAssessmentConclusion {
  readonly status: 'eligible' | 'not_eligible';
  readonly qualification: QuotaBasis | null;
  readonly assessedOn: LocalDate;
  readonly validUntil: LocalDate | null;
  readonly assessorPersonId?: Id | null;
  readonly assessorName?: string | null;
}

/** Return null unless a concluded Assessment belongs to this Organization, Person and Legal Entity. */
export type QuotaAssessmentSource = (ctx: OperationContext, input: {
  readonly assessmentId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}) => Promise<QuotaAssessmentConclusion | null>;

let source: QuotaAssessmentSource | undefined;

/** Register the occupational-health adapter from composition. */
export function registerQuotaAssessmentSource(adapter: QuotaAssessmentSource): () => void {
  if (source) throw new Error('people: Quota Assessment source already registered');
  source = adapter;
  return () => {
    if (source === adapter) source = undefined;
  };
}

export async function quotaAssessmentFor(ctx: OperationContext, input: Parameters<QuotaAssessmentSource>[1]): Promise<QuotaAssessmentConclusion | null> {
  return source ? source(ctx, input) : null;
}
