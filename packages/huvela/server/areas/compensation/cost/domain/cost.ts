import { HuvelaError } from '../../../../kernel/errors';
import { Rate } from '../../../../kernel/quantities';
import { LocalDate } from '../../../../kernel/time';

export const BUDGET_KINDS = ['existing', 'addition', 'reduction'] as const;
export type BudgetKind = (typeof BUDGET_KINDS)[number];
export type Axis = 'unit' | 'cost_centre';

export const monthOf = (day: LocalDate): LocalDate => LocalDate.parse(`${day.slice(0, 7)}-01`);
export function monthEnd(day: LocalDate): LocalDate {
  const first = monthOf(day);
  return LocalDate.addDays(monthOf(LocalDate.addDays(first, 32)), -1);
}

export function activeOn(segment: { from: LocalDate; to: LocalDate | null }, day: LocalDate): boolean {
  return segment.from <= day && (segment.to === null || day <= segment.to);
}

export function allocate<K>(shares: readonly { key: K; share: string }[]): { key: K | null; share: Rate }[] {
  const values = shares.map(({ key, share }) => ({ key, share: Rate.parse(share) }));
  const remainder = values.reduce((sum, { share }) => sum.minus(share), Rate.one);
  if (remainder.compare(Rate.zero) < 0 || values.some(({ share }) => share.compare(Rate.zero) <= 0)) {
    throw new HuvelaError('domain_rule_violated', { message: 'Invalid cost allocation' });
  }
  return remainder.isZero() ? values : [...values, { key: null, share: remainder }];
}

export function signedStock(lines: readonly { kind: BudgetKind; plannedFte: string | null }[]): string | null {
  let total: Rate | null = null;
  for (const { kind, plannedFte } of lines) {
    if (plannedFte === null) continue;
    const value = Rate.parse(plannedFte);
    total = kind === 'reduction' ? (total ?? Rate.zero).minus(value) : (total ?? Rate.zero).plus(value);
  }
  return total?.toDecimalString() ?? null;
}
