/**
 * How "My statements" lays out a person's statements: one group per year, newest first, each
 * newest period first, a standing statement before the one it replaced; narrowed to one
 * relationship when the person chose one. Pure, tested under `test/client/`.
 */
import type { MyStatementItem } from './types';

export interface StatementYear<I> {
  readonly year: number;
  readonly items: readonly I[];
}

export function statementsByYear<I extends Pick<MyStatementItem, 'year' | 'periodKey' | 'relationshipId' | 'state' | 'publishedAt'>>(items: readonly I[], relationshipId: string | null = null): StatementYear<I>[] {
  const shown = items.filter(item => relationshipId === null || item.relationshipId === relationshipId);
  const years = new Map<number, I[]>();
  for (const item of shown) years.set(item.year, [...(years.get(item.year) ?? []), item]);
  const order = (a: I, b: I) => b.periodKey.localeCompare(a.periodKey)
    || (a.state === b.state ? 0 : a.state === 'published' ? -1 : 1)
    || (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '');
  return [...years].sort(([a], [b]) => b - a).map(([year, list]) => ({ year, items: list.sort(order) }));
}
