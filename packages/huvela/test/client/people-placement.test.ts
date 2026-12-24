/**
 * The pure helpers of the `relationships/placement` client group: the cells a placement column
 * receives, a reference's label when its record is gone, and a share as a percentage.
 */
import { describe, expect, it } from 'vitest';
import { placementCellsOf, refLabel, sharePercent } from '../../app/areas/people/relationships/placement/types';

describe('the placement helpers', () => {
  it('reads a column\'s cells, and nothing from anything else', () => {
    const cells = [{ relationshipId: 'r1', unit: { id: 'u1', label: 'Vendas', code: null } }];
    expect(placementCellsOf(cells)).toEqual(cells);
    expect(placementCellsOf(null)).toEqual([]);
    expect(placementCellsOf({ relationshipId: 'r1' })).toEqual([]);
  });

  it('labels a reference by its name, else its code, else the fallback', () => {
    expect(refLabel({ id: 'j', label: 'Analista', code: 'ANA-01' }, '—')).toBe('Analista');
    expect(refLabel({ id: 'c', label: null, code: 'CC-100' }, '—')).toBe('CC-100');
    expect(refLabel({ id: 'x', label: null, code: null }, 'gone')).toBe('gone');
    expect(refLabel(null, 'gone')).toBe('gone');
  });

  it('shows a share as a percentage in the reader\'s locale', () => {
    expect(sharePercent('0.6', 'en')).toBe('60%');
    expect(sharePercent('1', 'en')).toBe('100%');
    expect(sharePercent('0.125', 'en')).toBe('12.5%');
  });
});
