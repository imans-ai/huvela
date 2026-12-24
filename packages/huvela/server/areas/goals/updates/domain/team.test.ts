import { describe, expect, it } from 'vitest';
import { orderTeam, rankOf } from './team';

describe('My team\'s order', () => {
  it('puts what needs action first and keeps names in order otherwise, whatever anyone\'s progress', () => {
    const rows = [
      { sortName: 'Alves, Ana', flags: [], progress: 1 },
      { sortName: 'Costa, Caio', flags: ['not_reported' as const], progress: null },
      { sortName: 'Dias, Dan', flags: ['at_risk' as const], progress: 0.1 },
      { sortName: 'Barros, Bia', flags: ['stale' as const, 'at_risk' as const], progress: 0.9 },
      { sortName: 'Eva, Elis', flags: ['manager_changed' as const], progress: 0.5 },
      { sortName: 'Abreu, Abel', flags: ['at_risk' as const], progress: 0.95 },
    ];
    expect(orderTeam(rows).map(row => row.sortName)).toEqual(['Eva, Elis', 'Barros, Bia', 'Abreu, Abel', 'Dias, Dan', 'Costa, Caio', 'Alves, Ana']);
    expect(rankOf({ flags: [] })).toBe(5);
  });
});
