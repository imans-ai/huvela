import { candidateCells, cellKey, decideTable } from '../../../../../kernel/disclosure';
import { Money, Ratio, roundingPolicy } from '../../../../../kernel/quantities';

export type EquitySex = 'female' | 'male';
export interface EquityCell {
  readonly group: string | null;
  readonly band: string | null;
  readonly state: 'shown' | 'suppressed';
  readonly reference: { count: number; mean: string; median: string } | null;
  readonly comparison: { count: number; mean: string; median: string } | null;
}

interface Row {
  readonly id: string;
  readonly sex: EquitySex | null;
  readonly group: string;
  readonly band: string | null;
  readonly amount: string;
}

export function payEquityCells(rows: readonly Row[], reference: EquitySex, currency: string, minimum: number): EquityCell[] {
  const views = [{ key: 'comparisons', groupBy: ['group', 'band', 'sex'] }];
  const cells = candidateCells({ views, rows: rows.map(({ id, group, band, sex }) => ({ id, group: { group, band, sex } })) });
  const decision = decideTable({ minimum: { family: minimum }, dimensions: [{ code: 'group' }, { code: 'band' }, { code: 'sex' }], views, cells });
  const members = new Map(cells.map(cell => [cell.key, cell.members]));
  const amounts = new Map(rows.map(row => [row.id, Money.parse(row.amount, currency)]));
  const rounding = roundingPolicy({ mode: 'half_even', scale: 4, point: 'equity' });
  function figures(fixed: Readonly<Record<string, string | null>>, sex: EquitySex) {
    const key = cellKey({ ...fixed, sex });
    if (decision.cells[key]?.decision !== 'shown') return null;
    const cellMembers = members.get(key);
    if (!cellMembers || typeof cellMembers === 'number') return null;
    const pay = cellMembers.flatMap(id => amounts.get(id) ?? []).sort((a, b) => a.compare(b));
    if (pay.length !== cellMembers.length) return null;
    const length = pay.length;
    const lower = pay[Math.floor((length - 1) / 2)];
    const upper = pay[Math.floor(length / 2)];
    if (!lower || !upper) return null;
    return {
      count: length, mean: Money.sum(pay, currency).times(Ratio.of(1, length)).round(rounding).toDecimalString(),
      median: lower.plus(upper).times(Ratio.of(1, 2)).round(rounding).toDecimalString(),
    };
  }
  return cells.filter(({ fixed }) => !Object.hasOwn(fixed, 'sex') && (!Object.hasOwn(fixed, 'band') || (fixed.band !== null && fixed.group !== undefined)))
    .map(({ fixed }): EquityCell => {
      const a = figures(fixed, reference);
      const b = figures(fixed, reference === 'male' ? 'female' : 'male');
      return { group: fixed.group ?? null, band: fixed.band ?? null, state: a && b ? 'shown' : 'suppressed', reference: a && b ? a : null, comparison: a && b ? b : null };
    });
}
