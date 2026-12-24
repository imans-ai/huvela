import { describe, expect, it } from 'vitest';
import { type Cell, ZERO_COUNTS, addTo, suppressCells } from './readership';

const cell = (key: string, addressed: number): Cell => ({ key, counts: addTo(ZERO_COUNTS, { addressed, pending: addressed }) });

describe('readership breakdowns', () => {
  it('gives no breakdown at all for an Audience under ten', () => {
    expect(suppressCells([cell('a', 6), cell('b', 3)])).toBeNull();
  });

  it('suppresses cells under five, and the next smallest when only one would be', () => {
    expect(suppressCells([cell('a', 20), cell('b', 8), cell('c', 2)])).toEqual([
      { key: 'a', counts: cell('a', 20).counts },
      { key: 'b', counts: null },
      { key: 'c', counts: null },
    ]);
    expect(suppressCells([cell('a', 20), cell('b', 3), cell('c', 2)])).toEqual([
      { key: 'a', counts: cell('a', 20).counts },
      { key: 'b', counts: null },
      { key: 'c', counts: null },
    ]);
    expect(suppressCells([cell('a', 6), cell('b', 5)])).toEqual([
      { key: 'a', counts: cell('a', 6).counts },
      { key: 'b', counts: cell('b', 5).counts },
    ]);
  });

  it('never adds attested into confirmed', () => {
    const counts = addTo(addTo(ZERO_COUNTS, { addressed: 1, attested: 1, pending: 1 }), { addressed: 1, confirmedPersonal: 1 });
    expect(counts).toMatchObject({ addressed: 2, attested: 1, pending: 1, confirmedPersonal: 1, confirmedKiosk: 0 });
  });
});
