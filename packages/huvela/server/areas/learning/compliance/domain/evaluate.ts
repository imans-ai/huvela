import { LocalDate } from '../../../../kernel/time';

export interface Evidence {
  state: 'active' | 'suspended' | 'voided';
  from: LocalDate;
  until: LocalDate | null;
  completedOn: LocalDate;
}

export type ComplianceStatus = 'met' | 'expiring' | 'due' | 'overdue' | 'expired' | 'eventual_due' | 'suspended' | 'prerequisite_missing' | 'exempt' | 'unknown' | 'needs_review';

export function evaluateRequirement<T extends Evidence>(input: {
  date: LocalDate; due: LocalDate; completedOnOrAfter?: LocalDate; evidence: readonly T[];
  available?: boolean; needsReview?: boolean; exempt?: boolean; missingPrerequisite?: boolean;
}): { status: ComplianceStatus; holding?: T } {
  const { date, due } = input;
  if (input.available === false) return { status: 'unknown' };
  if (input.needsReview) return { status: 'needs_review' };
  if (input.exempt) return { status: 'exempt' };
  const seen = input.evidence.filter(row => row.state !== 'voided' && row.from <= date);
  const current = seen.filter(row => row.until === null || row.until >= date);
  const active = current.filter(row => row.state === 'active');
  const holding = active.find(row => !input.completedOnOrAfter || row.completedOn >= input.completedOnOrAfter);
  if (holding) return { holding, status: holding.until && LocalDate.daysBetween(date, holding.until) <= 60 ? 'expiring' : 'met' };
  if (active[0]) return { status: 'eventual_due', holding: active[0] };
  if (current[0]) return { status: 'suspended', holding: current[0] };
  if (seen[0]) return { status: 'expired', holding: seen[0] };
  if (input.missingPrerequisite) return { status: 'prerequisite_missing' };
  return { status: due < date ? 'overdue' : 'due' };
}
