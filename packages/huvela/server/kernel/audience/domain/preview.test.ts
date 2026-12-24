import { describe, expect, it } from 'vitest';
import { breakdownCells } from './preview';

const members = (key: string, count: number, prefix = key) =>
  Array.from({ length: count }, (_, index) => ({ personId: `${prefix}-${index}`, keys: [key] }));

describe('the breakdown of a preview', () => {
  it('shows cells of five or more and hides smaller ones as "fewer than 5"', () => {
    const cells = breakdownCells([...members('a', 7), ...members('b', 5), ...members('c', 2), ...members('d', 4)]);
    expect(cells).toEqual([
      { key: 'a', count: 7, hidden: null },
      { key: 'b', count: 5, hidden: null },
      { key: 'c', count: null, hidden: 'fewer_than_minimum' },
      { key: 'd', count: null, hidden: 'fewer_than_minimum' },
    ]);
  });

  it('hides the smallest shown cell too when only one cell is hidden, so subtraction finds nothing', () => {
    const cells = breakdownCells([...members('a', 9), ...members('b', 6), ...members('c', 1)]);
    expect(cells).toEqual([
      { key: 'a', count: 9, hidden: null },
      { key: 'b', count: null, hidden: 'complementary' },
      { key: 'c', count: null, hidden: 'fewer_than_minimum' },
    ]);
    const released = cells.filter(cell => cell.count !== null);
    expect(released.reduce((sum, cell) => sum + cell.count!, 0)).toBe(9);
  });

  it('counts a person once in each cell of their member relationships', () => {
    const both = [{ personId: 'p', keys: ['a', 'b', 'a'] }];
    const cells = breakdownCells([...both, ...members('a', 4), ...members('b', 4)]);
    expect(cells).toEqual([{ key: 'a', count: 5, hidden: null }, { key: 'b', count: 5, hidden: null }]);
  });

  it('hides a lone small cell when it is the only one', () => {
    expect(breakdownCells(members('a', 3))).toEqual([{ key: 'a', count: null, hidden: 'fewer_than_minimum' }]);
    expect(breakdownCells([])).toEqual([]);
  });
});
