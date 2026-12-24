import { LocalDate } from '../../../../kernel/time';

export type Validity = { kind: 'none' | 'stated_on_document' } | { kind: 'duration'; months: number };

export function validityOf(validity: Validity, completedOn: LocalDate, reused: readonly LocalDate[] = [], statedUntil?: LocalDate) {
  const anchor = reused.reduce((oldest, date) => LocalDate.min(oldest, date), completedOn);
  const until = validity.kind === 'duration'
    ? LocalDate.addMonths(anchor, validity.months)
    : validity.kind === 'stated_on_document' ? statedUntil ?? null : null;
  return { anchor, until };
}
