import { describe, expect, it } from 'vitest';
import { aggregateDecisions, minimumOf } from '../index';

describe('aggregate disclosure', () => {
  const people = ['a', 'b', 'c', 'd', 'e'];
  const reason = (amounts: number[], previous?: string[]) => aggregateDecisions({
    minimum: { family: 5 },
    cells: [{ key: 'total', members: people, contributions: amounts.map((amount, i) => ({ person: people[i % 5]!, amount })), previous }],
  }).get('total');

  it('does not lower the floor or the family minimum', () => {
    expect(minimumOf({ family: 1, caller: 2 })).toBe(3);
    expect(minimumOf({ family: 8, caller: 5 })).toBe(8);
    expect(minimumOf({ family: 5, caller: 8 })).toBe(8);
  });

  it('uses absolute amounts grouped by Person and strict 50% and 75% boundaries', () => {
    expect(reason([50, 25, 10, 10, 5])).toBeUndefined();
    expect(reason([-51, 24, 10, 10, 5])).toBe('dominance');
    expect(reason([40, -36, 10, 9, 5])).toBe('dominance');
    expect(reason([25, 20, 10, 10, 5, -30])).toBe('dominance');
  });

  it('checks the symmetric difference from the preceding period only below twenty people', () => {
    expect(reason([1, 1, 1, 1, 1], people)).toBeUndefined();
    expect(reason([1, 1, 1, 1, 1], ['a', 'b', 'c', 'd', 'f'])).toBe('membership_change');
    expect(reason([1, 1, 1, 1, 1], [])).toBeUndefined();
    expect(aggregateDecisions({ minimum: { family: 5 }, cells: [{ key: 'large', members: Array.from({ length: 20 }, (_, i) => String(i)), previous: Array.from({ length: 19 }, (_, i) => String(i)) }] }).size).toBe(0);
  });

  it('rolls a small child into the parent without leaving it as the only hidden child', () => {
    const decision = aggregateDecisions({
      minimum: { family: 5 },
      cells: [{ key: 'total', members: [...people, 'f'] }, { key: 'large', members: people }, { key: 'small', members: ['f'] }],
      families: [{ parent: 'total', children: ['large', 'small'] }],
    });
    expect([...decision]).toEqual([['small', 'below_minimum'], ['large', 'complementary']]);
  });
});
