import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import {
  type ParentSpan, type UnitHistory, type UnitSpan, affectedInterval, closingBlockers, descendantsOn, findCycle, parentGap, parentOn, treeOn,
} from './tree';

const day = (text: string) => LocalDate.parse(text);
const id = (name: string) => name as Id;
const unit = (name: string, openedOn: string, closedOn: string | null = null): UnitSpan => ({
  unitId: id(name), openedOn: day(openedOn), closedOn: closedOn === null ? null : day(closedOn),
});
const version = (name: string, parent: string | null, from: string, to: string | null = null): ParentSpan => ({
  unitId: id(name), parentId: parent === null ? null : id(parent), from: day(from), to: to === null ? null : day(to),
});

/**
 * group → operations → plant → production; group → commercial → sales. On 2027-01-01 sales moves
 * under operations (a reorganization already planned).
 */
const history: UnitHistory = {
  units: [
    unit('group', '2020-01-01'),
    unit('operations', '2020-01-01'),
    unit('plant', '2020-01-01'),
    unit('production', '2020-01-01'),
    unit('commercial', '2020-01-01'),
    unit('sales', '2020-01-01'),
  ],
  versions: [
    version('group', null, '2020-01-01'),
    version('operations', 'group', '2020-01-01'),
    version('plant', 'operations', '2020-01-01'),
    version('production', 'plant', '2020-01-01'),
    version('commercial', 'group', '2020-01-01'),
    version('sales', 'commercial', '2020-01-01', '2027-01-01'),
    version('sales', 'operations', '2027-01-01'),
  ],
};

describe('the tree on a date', () => {
  it('gives each open unit its parent on that date, across a move', () => {
    expect(parentOn(history, id('sales'), day('2026-12-31'))).toBe('commercial');
    expect(parentOn(history, id('sales'), day('2027-01-01'))).toBe('operations');
    expect(parentOn(history, id('group'), day('2026-01-01'))).toBeNull();
    expect(parentOn(history, id('sales'), day('2019-12-31'))).toBeUndefined();
    expect(treeOn(history, day('2026-06-01')).size).toBe(6);
  });

  it('finds descendants on the date asked, the units asked first', () => {
    expect(descendantsOn(history, [id('operations')], day('2026-06-01'))).toEqual(['operations', 'plant', 'production']);
    expect(descendantsOn(history, [id('operations')], day('2027-02-01'))).toEqual(['operations', 'plant', 'sales', 'production']);
    expect(descendantsOn(history, [id('commercial')], day('2027-02-01'))).toEqual(['commercial']);
  });

  it('leaves out a closed unit and a unit not open yet', () => {
    const later: UnitHistory = {
      units: [...history.units.filter(item => item.unitId !== 'production'), unit('production', '2020-01-01', '2026-07-01'), unit('quality', '2026-09-01')],
      versions: [...history.versions, version('quality', 'plant', '2026-09-01')],
    };
    expect(descendantsOn(later, [id('plant')], day('2026-08-01'))).toEqual(['plant']);
    expect(descendantsOn(later, [id('plant')], day('2026-09-01'))).toEqual(['plant', 'quality']);
  });
});

describe('the interval a write rewrites', () => {
  it('runs a Change to the next row and a Correction to the end of its row', () => {
    expect(affectedInterval(history.versions, id('sales'), 'change', day('2026-03-01'))).toEqual({ from: '2026-03-01', to: '2027-01-01' });
    expect(affectedInterval(history.versions, id('sales'), 'change', day('2027-05-01'))).toEqual({ from: '2027-05-01', to: null });
    expect(affectedInterval(history.versions, id('sales'), 'correction', day('2025-01-01'))).toEqual({ from: '2025-01-01', to: '2027-01-01' });
  });
});

describe('cycle detection over an interval', () => {
  it('refuses a unit under its own descendant', () => {
    expect(findCycle(history, { unitId: id('operations'), parentId: id('production'), from: day('2026-01-01'), to: null }))
      .toEqual({ date: '2026-01-01', path: ['production', 'plant', 'operations'] });
    expect(findCycle(history, { unitId: id('plant'), parentId: id('plant'), from: day('2026-01-01'), to: null })).not.toBeNull();
  });

  it('accepts a move that stays a tree on every date', () => {
    expect(findCycle(history, { unitId: id('plant'), parentId: id('commercial'), from: day('2026-01-01'), to: null })).toBeNull();
    expect(findCycle(history, { unitId: id('commercial'), parentId: null, from: day('2026-01-01'), to: null })).toBeNull();
  });

  it('sees a cycle that only appears after a move already planned inside the interval', () => {
    // Operations under sales is fine while sales sits in commercial, and a cycle once sales moves under operations.
    const proposal = { unitId: id('operations'), parentId: id('sales'), from: day('2026-06-01'), to: null };
    expect(findCycle(history, proposal)).toEqual({ date: '2027-01-01', path: ['sales', 'operations'] });
    expect(findCycle(history, { ...proposal, to: day('2027-01-01') })).toBeNull();
  });

  it('checks only the dates the unit exists', () => {
    const closing: UnitHistory = { ...history, units: [...history.units.filter(item => item.unitId !== 'operations'), unit('operations', '2020-01-01', '2026-12-01')] };
    expect(findCycle(closing, { unitId: id('operations'), parentId: id('sales'), from: day('2026-06-01'), to: null })).toBeNull();
  });
});

describe('the parent over the interval', () => {
  it('must exist on every date the unit would sit under it', () => {
    const closing: UnitHistory = { ...history, units: [...history.units.filter(item => item.unitId !== 'commercial'), unit('commercial', '2020-01-01', '2026-09-01')] };
    expect(parentGap(closing, { unitId: id('plant'), parentId: id('commercial'), from: day('2026-03-01'), to: null })).toBe('2026-09-01');
    expect(parentGap(closing, { unitId: id('plant'), parentId: id('commercial'), from: day('2026-03-01'), to: day('2026-08-01') })).toBeNull();
    expect(parentGap(history, { unitId: id('plant'), parentId: id('unknown'), from: day('2026-03-01'), to: null })).toBe('2026-03-01');
  });
});

describe('closing rules', () => {
  it('blocks closing a unit that still has children on or after the date', () => {
    expect(closingBlockers(history, id('plant'), day('2026-06-01'))).toEqual(['production']);
    expect(closingBlockers(history, id('commercial'), day('2027-01-01'))).toEqual([]);
    expect(closingBlockers(history, id('commercial'), day('2026-06-01'))).toEqual(['sales']);
  });

  it('lets a unit close once its children closed or moved away before the date', () => {
    const moved: UnitHistory = {
      units: [...history.units.filter(item => item.unitId !== 'production'), unit('production', '2020-01-01', '2026-05-01')],
      versions: history.versions,
    };
    expect(closingBlockers(moved, id('plant'), day('2026-06-01'))).toEqual([]);
  });
});
