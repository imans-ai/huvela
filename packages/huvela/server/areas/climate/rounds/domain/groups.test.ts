import { describe, expect, it } from 'vitest';
import { type Placement, formReportingGroups } from './groups';

/** `count` people under `unitTop`, in `child` (`null`: assigned to `unitTop` itself). */
function people(unitTop: string, child: string | null, count: number, prefix = `${unitTop}:${child ?? 'direct'}`): Placement[] {
  return Array.from({ length: count }, (_, n) => ({ personId: `${prefix}:${n}`, unitTop, child }));
}

describe('Reporting Group merging', () => {
  it('keeps each child unit that reaches the threshold as its own group', () => {
    const formed = formReportingGroups([...people('plant', 'production', 12), ...people('plant', 'maintenance', 9)], 7);
    expect(formed.groups).toEqual([
      { key: 'unit:maintenance', unitTop: 'plant', members: ['maintenance'], residual: false, admitted: 9 },
      { key: 'unit:production', unitTop: 'plant', members: ['production'], residual: false, admitted: 12 },
    ]);
    expect(formed.assignment.get('plant:production:0')).toBe('unit:production');
  });

  it('merges the small candidates into one residual, the direct reports of the unit included', () => {
    const formed = formReportingGroups([
      ...people('plant', 'production', 12),
      ...people('plant', 'maintenance', 4),
      ...people('plant', 'quality', 3),
      ...people('plant', null, 2),
    ], 7);
    expect(formed.groups).toContainEqual({ key: 'residual:plant', unitTop: 'plant', members: ['direct', 'maintenance', 'quality'], residual: true, admitted: 9 });
    expect(formed.assignment.get('plant:quality:0')).toBe('residual:plant');
    expect(formed.assignment.get('plant:direct:1')).toBe('residual:plant');
  });

  it('lets a residual still under the threshold absorb the smallest remaining sibling', () => {
    const formed = formReportingGroups([
      ...people('plant', 'production', 20),
      ...people('plant', 'logistics', 8),
      ...people('plant', 'maintenance', 3),
      ...people('plant', 'quality', 2),
    ], 7);
    expect(formed.groups).toEqual([
      { key: 'unit:production', unitTop: 'plant', members: ['production'], residual: false, admitted: 20 },
      { key: 'residual:plant', unitTop: 'plant', members: ['logistics', 'maintenance', 'quality'], residual: true, admitted: 13 },
    ]);
  });

  it('gives no breakdown to a unit_top whose people together are under the threshold', () => {
    const formed = formReportingGroups([...people('lisbon', 'sales', 3), ...people('lisbon', null, 2), ...people('plant', 'production', 8)], 7);
    expect(formed.groups.map(group => group.key)).toEqual(['unit:production']);
    expect(formed.assignment.get('lisbon:sales:0')).toBeNull();
    expect(formed.assignment.get('lisbon:direct:0')).toBeNull();
  });

  it('assigns nobody without a unit_top, and decides the same groups whatever the order', () => {
    const placements = [...people('a', 'x', 7), ...people('a', 'y', 3), ...people('a', 'z', 3), { personId: 'p', unitTop: null, child: null }];
    const forward = formReportingGroups(placements, 7);
    const backward = formReportingGroups([...placements].reverse(), 7);
    expect(forward.assignment.get('p')).toBeNull();
    expect(backward.groups).toEqual(forward.groups);
    // Each formed group reaches the threshold.
    for (const group of forward.groups) expect(group.admitted).toBeGreaterThanOrEqual(7);
  });
});
