/**
 * The picture of "My team", pure: the cards in reading order, today's coverage (in, away, not yet
 * started) that the strip above them counts and filters by, and where each card sits around the
 * manager from `@3xl`. No Vue, no Nuxt.
 *
 * - The cards are the reports in the server's order (by name), then the people coming, by their
 *   first day. A report away for the whole day is `away`; someone coming is `not_started`.
 * - The strip shows who is away, never whether the team has enough people (that threshold was
 *   deferred).
 * - Positions are derived on every render and never stored: the manager takes the middle cell of
 *   the middle row, the cards fill the other cells row by row, so the order of the links in the
 *   document is the order a reader sees.
 */
import type { IncomingReport, TeamReport } from './types';

export const COVERAGE_SEGMENTS = ['in', 'away', 'not_started'] as const;
export type CoverageSegment = (typeof COVERAGE_SEGMENTS)[number];

export type TeamCard
  = | { readonly kind: 'report'; readonly key: string; readonly segment: 'in' | 'away'; readonly report: TeamReport }
    | { readonly kind: 'incoming'; readonly key: string; readonly segment: 'not_started'; readonly incoming: IncomingReport };

/** The cards of the page, in reading order. */
export function teamCards(team: { readonly reports: readonly TeamReport[]; readonly incoming: readonly IncomingReport[] }): TeamCard[] {
  const reports = team.reports.map((report): TeamCard => ({
    kind: 'report',
    key: `report:${report.relationshipId}`,
    segment: report.away ? 'away' : 'in',
    report,
  }));
  const incoming = [...team.incoming]
    .sort((a, b) => (a.startsOn < b.startsOn ? -1 : a.startsOn > b.startsOn ? 1 : 0))
    .map((person): TeamCard => ({ kind: 'incoming', key: `incoming:${person.relationshipId}`, segment: 'not_started', incoming: person }));
  return [...reports, ...incoming];
}

/** How many cards each segment of the strip holds. */
export function coverageCounts(cards: readonly TeamCard[]): Record<CoverageSegment, number> {
  const counts: Record<CoverageSegment, number> = { in: 0, away: 0, not_started: 0 };
  for (const card of cards) counts[card.segment] += 1;
  return counts;
}

/** The cards of one segment, or all of them when no segment is chosen (or the key is unknown). */
export function cardsIn(cards: readonly TeamCard[], segment: string | null): TeamCard[] {
  if (segment === null || !(COVERAGE_SEGMENTS as readonly string[]).includes(segment)) return [...cards];
  return cards.filter(card => card.segment === segment);
}

/** A cell of the CSS grid, as 1-based grid lines. */
export interface GridCell {
  readonly row: number;
  readonly column: number;
}

export interface RingLayout {
  readonly columns: number;
  readonly rows: number;
  /** The manager's cell. */
  readonly centre: GridCell;
  /** One cell per card, in reading order. */
  readonly cells: readonly GridCell[];
}

/** Three columns for a small team or a narrow container, five for a larger team on a wide one. */
export function ringColumns(count: number, wide: boolean): number {
  return count > 8 && wide ? 5 : 3;
}

/**
 * The manager in the middle of `columns` (odd, at least three) and `count` cards around: row by
 * row, skipping the manager's cell. With eight cards and three columns the manager is the centre
 * of a three by three square. The manager never sits after the last card.
 */
export function ringLayout(count: number, columns: number): RingLayout {
  const width = Math.max(3, columns % 2 === 0 ? columns + 1 : columns);
  const cards = Math.max(0, Math.floor(count));
  const rows = Math.max(1, Math.ceil((cards + 1) / width));
  const middle = Math.floor((rows - 1) / 2) * width + Math.floor(width / 2);
  const centreIndex = Math.min(middle, cards);
  const at = (index: number): GridCell => ({ row: Math.floor(index / width) + 1, column: (index % width) + 1 });
  const cells: GridCell[] = [];
  for (let index = 0; cells.length < cards; index++) {
    if (index !== centreIndex) cells.push(at(index));
  }
  return { columns: width, rows, centre: at(centreIndex), cells };
}
