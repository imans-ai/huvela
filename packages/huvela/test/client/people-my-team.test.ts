/**
 * The picture of "My team": the cards in reading order, the coverage strip's counts and filter, and
 * the manager-centred grid.
 */
import { describe, expect, it } from 'vitest';
import { cardsIn, coverageCounts, ringColumns, ringLayout, teamCards } from '../../app/areas/people/management/team-picture';
import type { IncomingReport, TeamReport } from '../../app/areas/people/management/types';

function report(id: string, away = false): TeamReport {
  return {
    relationshipId: id,
    personId: `p-${id}`,
    name: id,
    initials: null,
    source: 'unit_head',
    since: '2020-01-01',
    leavingOn: null,
    coveredBy: null,
    covering: null,
    away: away ? { from: '2026-11-10', until: '2026-11-20', untilIsEstimate: false } : null,
    unit: null,
    job: null,
  };
}

const incoming = (id: string, startsOn: string): IncomingReport => ({ relationshipId: id, personId: `p-${id}`, name: id, startsOn });

describe('the cards of My team', () => {
  const cards = teamCards({ reports: [report('a'), report('b', true), report('c')], incoming: [incoming('y', '2026-12-10'), incoming('x', '2026-12-01')] });

  it('lists the reports in the server order, then the people coming by their first day', () => {
    expect(cards.map(card => card.key)).toEqual(['report:a', 'report:b', 'report:c', 'incoming:x', 'incoming:y']);
    expect(cards.map(card => card.segment)).toEqual(['in', 'away', 'in', 'not_started', 'not_started']);
  });

  it('counts in, away and not yet started, and filters by a segment', () => {
    expect(coverageCounts(cards)).toEqual({ in: 2, away: 1, not_started: 2 });
    expect(cardsIn(cards, 'away').map(card => card.key)).toEqual(['report:b']);
    expect(cardsIn(cards, null)).toHaveLength(5);
    expect(cardsIn(cards, 'unknown')).toHaveLength(5);
  });

  it('counts nothing for an empty team', () => {
    expect(coverageCounts(teamCards({ reports: [], incoming: [] }))).toEqual({ in: 0, away: 0, not_started: 0 });
  });
});

describe('the manager-centred grid', () => {
  const key = (cell: { row: number; column: number }) => `${cell.row}:${cell.column}`;

  it('puts the manager in the middle of eight cards', () => {
    const layout = ringLayout(8, 3);
    expect(layout).toMatchObject({ columns: 3, rows: 3, centre: { row: 2, column: 2 } });
    expect(layout.cells.map(key)).toEqual(['1:1', '1:2', '1:3', '2:1', '2:3', '3:1', '3:2', '3:3']);
  });

  it('keeps the cards in reading order, never on the manager\'s cell, and the manager never after the last card', () => {
    for (const count of [0, 1, 2, 3, 5, 9, 14, 30]) {
      for (const columns of [3, 5]) {
        const layout = ringLayout(count, columns);
        const order = layout.cells.map(cell => (cell.row - 1) * layout.columns + cell.column);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        expect(layout.cells).toHaveLength(count);
        expect(layout.cells.map(key)).not.toContain(key(layout.centre));
        expect((layout.centre.row - 1) * layout.columns + layout.centre.column).toBeLessThanOrEqual(count + 1);
      }
    }
    expect(ringLayout(0, 3).centre).toEqual({ row: 1, column: 1 });
    expect(ringLayout(2, 3).cells.map(key)).toEqual(['1:1', '1:3']);
  });

  it('centres the manager among fourteen cards on five columns, and uses an odd width', () => {
    expect(ringLayout(14, 5)).toMatchObject({ rows: 3, centre: { row: 2, column: 3 } });
    expect(ringLayout(4, 4).columns).toBe(5);
    expect(ringColumns(8, true)).toBe(3);
    expect(ringColumns(14, true)).toBe(5);
    expect(ringColumns(14, false)).toBe(3);
  });
});
