import { expect, it } from 'vitest';
import { composePaths } from './paths';

it('deduplicates possible paths, suppresses an architectural path and never emits a hidden Job', () => {
  const result = composePaths({ current: 'a', visible: ['a', 'b', 'c', 'd'], lateral: ['b', 'd'], typical: [
    { id: 'b', reason: 'next_rank' }, { id: 'private', reason: 'management' },
  ], links: [{ id: 'd', kind: 'suppress', note: null }, { id: 'c', kind: 'add', note: 'Quality work' }] });
  expect(result).toEqual([{ id: 'b', reason: 'next_rank', note: null }, { id: 'c', reason: 'curated', note: 'Quality work' }]);
});
