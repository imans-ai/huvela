import type { LocalDate } from '../../../../kernel/time';

export interface Restriction {
  readonly type: 'no_night_work' | 'no_lifting' | 'no_activity';
  readonly from: LocalDate;
  readonly until: LocalDate | null;
  readonly activity?: string;
}

export interface FitnessScope { functionCode?: string; activity?: string }
export interface FitnessEvidence {
  official: string;
  conclusion: 'fit' | 'unfit';
  functionCode: string;
  activities: readonly string[];
  determinedOn: LocalDate;
  validUntil: LocalDate | null;
  restrictions: readonly Restriction[];
}
export interface FitnessView {
  value: 'fit' | 'restricted' | 'unfit' | 'pending' | 'unknown';
  official?: string;
  determinedOn?: LocalDate;
  overdue?: boolean;
  validUntil?: LocalDate;
}

export function deriveFitness(input: { evidence: readonly FitnessEvidence[]; date: LocalDate; scope?: FitnessScope; pending: boolean; overdue: boolean }): FitnessView {
  const { scope, date } = input;
  const current = input.evidence.find(row => row.determinedOn <= date
    && (!scope?.functionCode || row.functionCode === scope.functionCode)
    && (!scope?.activity || row.activities.includes(scope.activity)));
  if (!current) return { value: input.pending ? 'pending' : 'unknown' };
  if (scope?.activity && current.conclusion === 'fit' && (!current.validUntil || current.validUntil < date)) return { value: 'unknown', ...(current.validUntil ? { validUntil: current.validUntil } : {}) };
  const restricted = current.restrictions.some(row => row.from <= date && (!row.until || date < row.until)
    && (!scope?.activity || !row.activity || row.activity === scope.activity));
  return {
    value: current.conclusion === 'unfit' ? 'unfit' : restricted ? 'restricted' : 'fit',
    official: current.official,
    determinedOn: current.determinedOn,
    overdue: input.overdue,
    ...(scope?.activity && current.validUntil ? { validUntil: current.validUntil } : {}),
  };
}
