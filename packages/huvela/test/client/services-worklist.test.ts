import { describe, expect, it } from 'vitest';
import { conditionOf, moved, ruleKindOf, rulesInputOf, stateOf } from '../../app/areas/services/desk/routing';

const PLANT = '00000000-0000-4000-8000-0000000000e1';
const ENTITY = '00000000-0000-4000-8000-00000000000a';

describe('the routing editor on the client', () => {
  it('edits one condition per rule and keeps a stored rule with several until it is changed', () => {
    expect(ruleKindOf({ establishmentId: PLANT })).toBe('establishment');
    expect(ruleKindOf({ legalEntityId: ENTITY })).toBe('legal_entity');
    expect(ruleKindOf({ country: 'PT' })).toBe('country');
    const single = stateOf({ when: { establishmentId: PLANT }, desk: 'plant' });
    expect(single).toEqual({ kind: 'establishment', value: PLANT, desk: 'plant', when: null });
    const several = stateOf({ when: { legalEntityId: ENTITY, country: 'BR' }, desk: 'hr' });
    expect(conditionOf(several)).toEqual({ legalEntityId: ENTITY, country: 'BR' });
    expect(conditionOf({ kind: 'country', value: ' pt ', desk: 'lisbon', when: null })).toEqual({ country: 'PT' });
    expect(rulesInputOf([single])).toEqual([{ when: { establishmentId: PLANT }, desk: 'plant' }]);
  });

  it('moves a rule up or down, and nowhere past the ends', () => {
    expect(moved(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moved(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moved(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moved(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });
});
