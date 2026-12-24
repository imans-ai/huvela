import { ANY, suppressionLattice } from '../../../../kernel/disclosure';
import type { Id } from '../../../../kernel/ids';

export interface ProgrammeMember {
  unitId: Id | null;
  hasPlan: boolean;
  due: number;
  updated: number;
  stale: number;
}

/** Unit cells partition the population. Suppress complementary cells before selecting a view. */
export function programmeCell(members: readonly ProgrammeMember[], unitId: Id | undefined, minimum = 5) {
  const lattice = suppressionLattice(members.map(member => ({ values: [member.unitId], count: 1 })), 1, minimum);
  const cell = [unitId ?? ANY] as const;
  if (lattice.count(cell) < minimum || lattice.hidden(cell)) return { state: 'suppressed' as const };
  const cohort = unitId ? members.filter(member => member.unitId === unitId) : members;
  return {
    state: 'released' as const,
    adoption: { numerator: cohort.filter(({ hasPlan }) => hasPlan).length, denominator: cohort.length },
    updates: { numerator: cohort.reduce((sum, row) => sum + row.updated, 0), denominator: cohort.reduce((sum, row) => sum + row.due, 0) },
    stale: cohort.reduce((sum, row) => sum + row.stale, 0),
  };
}
