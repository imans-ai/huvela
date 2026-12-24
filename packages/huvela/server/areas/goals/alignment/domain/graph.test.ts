import { expect, it } from 'vitest';
import { adoption, reaches } from './graph';

it('finds transitive dependencies and self-links even when other branches exist', () => {
  const edges = [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }, { from: 'c', to: 'd' }];
  expect(reaches(edges, 'a', 'd')).toBe(true);
  expect(reaches(edges, 'd', 'a')).toBe(false);
  expect(reaches(edges, 'd', 'd')).toBe(true);
});

it('suppresses every adoption number below five', () => {
  expect(adoption(4, 4, 1)).toBeNull();
  expect(adoption(5, 4, 1)).toEqual({ eligible: 5, withPlan: 4, stale: 1 });
});
