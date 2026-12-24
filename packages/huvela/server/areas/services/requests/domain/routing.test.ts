import { describe, expect, it } from 'vitest';
import { checkRoutingRules, isRoutingProblem, routeOf, routingTargets } from './routing';

const BR_A = '00000000-0000-4000-8000-00000000000a';
const BR_B = '00000000-0000-4000-8000-00000000000b';
const PT = '00000000-0000-4000-8000-00000000000c';
const PLANT = '00000000-0000-4000-8000-0000000000e1';
const OFFICE = '00000000-0000-4000-8000-0000000000e2';
const LISBON = '00000000-0000-4000-8000-0000000000e3';

describe('routeOf', () => {
  const rules = [
    { when: { establishmentId: PLANT }, desk: 'plant' },
    { when: { country: 'PT' }, desk: 'lisbon' },
    { when: { legalEntityId: BR_A, country: 'BR' }, desk: 'hr_a' },
  ];

  it('takes the first rule whose every condition holds, else the default Desk', () => {
    expect(routeOf(rules, 'hr', { legalEntityId: BR_A, country: 'BR', establishmentId: PLANT })).toEqual({ desk: 'plant', rule: 0 });
    expect(routeOf(rules, 'hr', { legalEntityId: BR_A, country: 'BR', establishmentId: OFFICE })).toEqual({ desk: 'hr_a', rule: 2 });
    expect(routeOf(rules, 'hr', { legalEntityId: PT, country: 'PT', establishmentId: LISBON })).toEqual({ desk: 'lisbon', rule: 1 });
    expect(routeOf(rules, 'hr', { legalEntityId: BR_B, country: 'BR', establishmentId: null })).toEqual({ desk: 'hr', rule: null });
  });

  it('never matches an Establishment condition when the Establishment is not known', () => {
    expect(routeOf(rules, 'hr', { legalEntityId: BR_B, country: 'BR', establishmentId: null }).rule).toBeNull();
  });
});

describe('checkRoutingRules', () => {
  it('cleans the rules and refuses what cannot route', () => {
    expect(checkRoutingRules([{ when: { country: 'pt', legalEntityId: '' }, desk: 'lisbon' }])).toEqual([{ when: { country: 'PT' }, desk: 'lisbon' }]);
    const problem = (input: unknown) => {
      const checked = checkRoutingRules(input);
      return isRoutingProblem(checked) ? checked.rule : null;
    };
    expect(problem('x')).toBe('routing_rules');
    expect(problem([{ when: {}, desk: 'hr' }])).toBe('routing_condition_required');
    expect(problem([{ when: { country: 'Portugal' }, desk: 'hr' }])).toBe('routing_country');
    expect(problem([{ when: { legalEntityId: 'abc' }, desk: 'hr' }])).toBe('routing_condition');
    expect(problem([{ when: { unit: BR_A }, desk: 'hr' }])).toBe('routing_condition');
    expect(problem([{ when: { country: 'PT' }, desk: 'Lisbon HR' }])).toBe('desk_key');
    expect(problem([{ when: { country: 'PT' }, desk: 'a' }, { when: { country: 'PT' }, desk: 'b' }])).toBe('routing_rule_repeated');
    expect(problem(Array.from({ length: 51 }, (_, index) => ({ when: { country: 'PT' }, desk: `d${index}` })))).toBe('too_many');
  });
});

describe('routingTargets', () => {
  const places = [
    { legalEntityId: BR_A, country: 'BR', establishmentIds: [PLANT, OFFICE] },
    { legalEntityId: BR_B, country: 'BR', establishmentIds: [] },
    { legalEntityId: PT, country: 'PT', establishmentIds: [LISBON] },
  ];

  it('lists which Legal Entities each rule and the default Desk receive, in rule order', () => {
    const rules = [
      { when: { establishmentId: PLANT }, desk: 'plant' },
      { when: { establishmentId: LISBON }, desk: 'lisbon' },
    ];
    expect(routingTargets(rules, 'hr', places)).toEqual([
      { rule: 0, desk: 'plant', legalEntityId: BR_A },
      { rule: 1, desk: 'lisbon', legalEntityId: PT },
      // The rest of BR_A, all of BR_B, and Lisbon people whose Establishment is not known.
      { rule: null, desk: 'hr', legalEntityId: BR_A },
      { rule: null, desk: 'hr', legalEntityId: BR_B },
      { rule: null, desk: 'hr', legalEntityId: PT },
    ]);
  });

  it('drops a rule an earlier one shadows, and the default Desk when rules take everything', () => {
    const rules = [
      { when: { country: 'BR' }, desk: 'brazil' },
      { when: { legalEntityId: BR_A }, desk: 'never' },
      { when: { legalEntityId: PT }, desk: 'lisbon' },
      { when: { legalEntityId: BR_B, establishmentId: LISBON }, desk: 'nowhere' },
    ];
    expect(routingTargets(rules, 'hr', places)).toEqual([
      { rule: 0, desk: 'brazil', legalEntityId: BR_A },
      { rule: 0, desk: 'brazil', legalEntityId: BR_B },
      { rule: 2, desk: 'lisbon', legalEntityId: PT },
    ]);
  });
});
