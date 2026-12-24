import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { checkAllocation, costCentreCycle, shareUnits } from './allocation';

const id = (name: string) => name as Id;

describe('allocation fractions', () => {
  it('accepts shares that add up to exactly 1 and writes them canonically', () => {
    expect(checkAllocation([{ costCentreId: id('a'), share: '0.60' }, { costCentreId: id('b'), share: '0.4' }])).toEqual({
      valid: true,
      rows: [{ costCentreId: 'a', share: '0.6' }, { costCentreId: 'b', share: '0.4' }],
    });
    expect(checkAllocation([{ costCentreId: id('a'), share: '1.0' }])).toEqual({ valid: true, rows: [{ costCentreId: 'a', share: '1' }] });
    expect(checkAllocation([
      { costCentreId: id('a'), share: '0.3333' },
      { costCentreId: id('b'), share: '0.3333' },
      { costCentreId: id('c'), share: '0.3334' },
    ]).valid).toBe(true);
  });

  it('refuses a sum other than 1, without floating-point error', () => {
    expect(checkAllocation([{ costCentreId: id('a'), share: '0.1' }, { costCentreId: id('b'), share: '0.2' }, { costCentreId: id('c'), share: '0.7' }]).valid).toBe(true);
    expect(checkAllocation([{ costCentreId: id('a'), share: '0.5' }, { costCentreId: id('b'), share: '0.4' }])).toEqual({ valid: false, issue: 'sum_not_one', index: null });
  });

  it('names the row that is wrong', () => {
    expect(checkAllocation([])).toEqual({ valid: false, issue: 'empty', index: null });
    expect(checkAllocation([{ costCentreId: id('a'), share: '1' }, { costCentreId: id('b'), share: 'half' }])).toMatchObject({ issue: 'share_format', index: 1 });
    expect(checkAllocation([{ costCentreId: id('a'), share: '0.12345' }])).toMatchObject({ issue: 'share_format', index: 0 });
    expect(checkAllocation([{ costCentreId: id('a'), share: '0' }])).toMatchObject({ issue: 'share_range', index: 0 });
    expect(checkAllocation([{ costCentreId: id('a'), share: '1.5' }])).toMatchObject({ issue: 'share_range', index: 0 });
    expect(checkAllocation([{ costCentreId: id('a'), share: '0.5' }, { costCentreId: id('a'), share: '0.5' }])).toMatchObject({ issue: 'duplicate_centre', index: 1 });
  });

  it('reads a share as whole ten-thousandths', () => {
    expect(shareUnits('0.6')).toBe(6000);
    expect(shareUnits(' 1 ')).toBe(10000);
    expect(shareUnits('-0.5')).toBeNull();
    expect(shareUnits('.5')).toBeNull();
  });
});

describe('Cost Centre parents', () => {
  const parents = new Map<Id, Id | null>([[id('root'), null], [id('mid'), id('root')], [id('leaf'), id('mid')]]);

  it('refuses a centre under itself or its descendant', () => {
    expect(costCentreCycle(parents, id('root'), id('leaf'))).toEqual(['leaf', 'mid', 'root']);
    expect(costCentreCycle(parents, id('mid'), id('mid'))).toEqual(['mid']);
  });

  it('accepts any other parent, or none', () => {
    expect(costCentreCycle(parents, id('leaf'), id('root'))).toBeNull();
    expect(costCentreCycle(parents, id('leaf'), null)).toBeNull();
  });
});
