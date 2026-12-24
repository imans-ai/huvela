import { belowMinimum } from '../../../../kernel/disclosure';
import type { RaterCut, RaterGroup } from '../../../../kernel/questionnaire';

export interface PooledInput {
  readonly cut: RaterCut;
  readonly groups: readonly RaterGroup[];
}

/** One thin nonempty Relation collapses the cut, never both cuts. */
export function poolRelations(counts: Readonly<Record<string, number>>, minimum: number): RaterCut {
  const nonempty = Object.values(counts).filter(count => count > 0);
  if (belowMinimum(nonempty.reduce((total, count) => total + count, 0), minimum)) return 'none';
  return nonempty.some(count => belowMinimum(count, minimum)) ? 'pooled' : 'relations';
}
