import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export type RequirementDue = { kind: 'before_start' } | { kind: 'within_days'; days: number } | { kind: 'by_date'; date: LocalDate };
export interface SourcedRequirement {
  certificationCode: string;
  reason: string;
  due: LocalDate;
  completedOnOrAfter?: LocalDate;
  beforeStart?: boolean;
}
export interface RequirementSource {
  key: string;
  /** Null means the source cannot answer on the requested date. An empty array is authoritative. */
  requirementsFor(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate }): Promise<readonly SourcedRequirement[] | null>;
}

const sources = new Map<string, RequirementSource>();

/** Composition only. The returned function unregisters this adapter in contract tests. */
export function registerRequirementSource(source: RequirementSource): () => void {
  if (!/^[a-z][a-z0-9-]*$/.test(source.key) || source.key === 'learning' || sources.has(source.key)) throw new TypeError(`Invalid or duplicate learning requirement source: ${source.key}`);
  sources.set(source.key, source);
  return () => {
    if (sources.get(source.key) === source) sources.delete(source.key);
  };
}

export const requirementSources = () => [...sources.values()];
