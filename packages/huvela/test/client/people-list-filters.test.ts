/**
 * The people list's filters on the list grammar: the values a contributed filter holds, the names
 * its filters take in the URL, and the unit tree whose branches pick a unit with the units below
 * it.
 */
import { describe, expect, it } from 'vitest';
import { filterValue, filterValues, peopleFilterParams } from '../../app/areas/people/frames';
import { UNIT_BRANCH, unitFilterTree } from '../../app/areas/people/relationships/placement/filters';

describe('the values of a people-list filter', () => {
  it('read none from an empty value and one or several from a comma list', () => {
    expect(filterValues('')).toEqual([]);
    expect(filterValues(null)).toEqual([]);
    expect(filterValues('a')).toEqual(['a']);
    expect(filterValues(' a, b,,a ')).toEqual(['a', 'b']);
  });

  it('write the values chosen as a comma list, and none as any', () => {
    expect(filterValue([])).toEqual('');
    expect(filterValue(['a', 'b', 'a'])).toEqual('a,b');
  });
});

describe('the URL names of the people list\'s filters', () => {
  it('drop the group, and keep the whole id where the short name is taken', () => {
    expect(peopleFilterParams(['relationships-core.status', 'relationships-placement.unit', 'other-group.unit', 'custom.sort'])).toEqual({
      'relationships-core.status': 'status',
      'relationships-placement.unit': 'unit',
      'other-group.unit': 'other-group.unit',
      'custom.sort': 'custom.sort',
    });
  });
});

describe('the unit filter\'s tree', () => {
  it('makes a unit with units below a branch whose first leaf is the unit itself', () => {
    const tree = unitFilterTree([
      { id: 'root', parentId: null, name: 'Grupo' },
      { id: 'sales', parentId: 'root', name: 'Vendas' },
      { id: 'north', parentId: 'sales', name: 'Norte' },
      { id: 'hr', parentId: 'root', name: 'RH' },
      { id: 'lost', parentId: 'gone', name: 'Órfã' },
    ], name => `${name} (own)`);
    expect(tree).toEqual([
      {
        value: `${UNIT_BRANCH}root`,
        label: 'Grupo',
        children: [
          { value: 'root', label: 'Grupo (own)' },
          { value: `${UNIT_BRANCH}sales`, label: 'Vendas', children: [{ value: 'sales', label: 'Vendas (own)' }, { value: 'north', label: 'Norte' }] },
          { value: 'hr', label: 'RH' },
        ],
      },
      { value: 'lost', label: 'Órfã' },
    ]);
  });
});
