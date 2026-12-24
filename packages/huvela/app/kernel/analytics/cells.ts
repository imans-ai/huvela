/**
 * Pure helpers of the analytics client: the totals of an evaluation in bucket order, how a value
 * reads in its unit, the copy key of a cell that has no value, the rows and gaps a chart draws, and
 * the whole-month periods the `PeriodPicker` edits. No Vue, no Nuxt; tested under `test/client/`.
 */
import type { CellReason, CellState, Evaluation, MetricCell, Period, Unit } from './types';

/** The cells that fix no dimension, one per bucket, in the order the server sent them. */
export const totalsOf = (evaluation: Pick<Evaluation, 'cells'>): MetricCell[] =>
  evaluation.cells.filter(cell => Object.keys(cell.coordinates).length === 0);

/** The last bucket's total: what a number tile shows. */
export const latestTotal = (evaluation: Pick<Evaluation, 'cells'>): MetricCell | null => totalsOf(evaluation).at(-1) ?? null;

const DIGITS: Record<Unit, number> = { count: 0, fte: 2, percent: 1, days: 1, hours: 1, ratio: 2, money: 2 };

/** A value in its unit, in the reader's locale; a percentage arrives already multiplied by 100. */
export function formatValue(value: number, unit: Unit, locale: string): string {
  if (unit === 'percent') return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: DIGITS.percent }).format(value / 100);
  return new Intl.NumberFormat(locale, { maximumFractionDigits: DIGITS[unit] }).format(value);
}

/** The copy key that says why a cell has no value; `null` for a value. */
export function reasonKey(cell: { readonly state: CellState; readonly reason: CellReason | string | null }): string | null {
  if (cell.state === 'value') return null;
  return cell.reason ? `huvela.analytics.reasons.${cell.reason}` : `huvela.analytics.cell_states.${cell.state}`;
}

/** The rows of a trend: one per bucket with the total's value, and the buckets without one. */
export function trendOf(evaluation: Pick<Evaluation, 'cells'>, key = 'value'): {
  rows: { bucket: string; [series: string]: string | number | null }[];
  gaps: { index: string; key: string; state: CellState; reason: CellReason | null }[];
} {
  const rows: { bucket: string; [series: string]: string | number | null }[] = [];
  const gaps: { index: string; key: string; state: CellState; reason: CellReason | null }[] = [];
  for (const cell of totalsOf(evaluation)) {
    rows.push({ bucket: cell.bucket, [key]: cell.state === 'value' ? cell.value : null });
    if (cell.state !== 'value') gaps.push({ index: cell.bucket, key, state: cell.state, reason: cell.reason });
  }
  return { rows, gaps };
}

const pad = (value: number) => String(value).padStart(2, '0');

/** `YYYY-MM` of a date. */
export const monthOf = (date: string): string => date.slice(0, 7);

/** The whole months from `fromMonth` to `toMonth` (`YYYY-MM`), first and last day included. */
export function monthsPeriod(fromMonth: string, toMonth: string): Period {
  const [first, last] = fromMonth <= toMonth ? [fromMonth, toMonth] : [toMonth, fromMonth];
  const [year, month] = last.split('-').map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${first}-01`, to: `${year}-${pad(month)}-${pad(lastDay)}` };
}

/** The last `months` whole months ending with the month of `on`. */
export function lastMonths(on: string, months: number): Period {
  const [year, month] = monthOf(on).split('-').map(Number) as [number, number];
  const start = new Date(Date.UTC(year, month - months, 1));
  return monthsPeriod(`${start.getUTCFullYear()}-${pad(start.getUTCMonth() + 1)}`, monthOf(on));
}
