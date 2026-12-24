import { describe, expect, it } from 'vitest';
import type { PackDataSchema } from '../../persons/ports';
import { missingPackFields, requiredPackFields, upgradePackData } from './pack-data';
import { FIELD_GROUPS, FIELD_GROUP_RULES, allowedPolicies, effectivePolicy, refusalOfChoice, routeOfChange } from './policy';
import { REQUEST_STATES, isEditable, isOpen, nextState } from './requests';

describe('the policy of a field group', () => {
  it('starts from the defaults of the session log', () => {
    const defaults = Object.fromEntries(FIELD_GROUPS.map(group => [group, effectivePolicy(group, { bounds: [] }).policy]));
    expect(defaults).toEqual({
      profile: 'direct',
      preferred_name: 'direct',
      pronouns: 'direct',
      personal_phone: 'direct',
      emergency_contacts: 'direct',
      address: 'request',
      names: 'request',
      marital_status: 'request',
      education: 'request',
      nationality: 'request',
      personal_email: 'request',
      immigration: 'request',
      sex: 'hr_only',
      birth: 'hr_only',
    });
  });

  it('gives every group one Data Class: the profile groups are directory data, the rest personal identity', () => {
    expect(FIELD_GROUPS.filter(group => FIELD_GROUP_RULES[group].dataClass === 'directory')).toEqual(['profile', 'preferred_name', 'pronouns']);
  });

  it('takes the Organization\'s choice only inside the bounds every pack sets', () => {
    expect(effectivePolicy('address', { chosen: 'direct', bounds: [] }).policy).toBe('direct');
    const bounds = [{ group: 'address' as const, allowed: ['request', 'hr_only'] as const }];
    expect(effectivePolicy('address', { chosen: 'direct', bounds }).policy).toBe('request');
    expect(effectivePolicy('address', { chosen: 'hr_only', bounds }).policy).toBe('hr_only');
    expect(refusalOfChoice('address', 'direct', bounds)).toBe('outside_pack_bounds');
    expect(refusalOfChoice('address', 'hr_only', bounds)).toBeNull();
  });

  it('lets the strictest of two packs win, and falls back to the least strict policy both allow', () => {
    const bounds = [
      { group: 'names' as const, allowed: ['request', 'hr_only'] as const },
      { group: 'names' as const, allowed: ['hr_only'] as const, evidenceRequired: true },
    ];
    expect(allowedPolicies('names', bounds)).toEqual(['hr_only']);
    expect(effectivePolicy('names', { chosen: 'request', bounds })).toEqual({ policy: 'hr_only', evidenceRequired: true, allowed: ['hr_only'] });
    expect(effectivePolicy('pronouns', { bounds: [{ group: 'pronouns', allowed: ['request'] }] }).policy).toBe('request');
  });

  it('applies a direct change, requests a request group and refuses an HR-only group for the person; applies anything for HR', () => {
    expect(routeOfChange({ policy: 'direct', self: true })).toBe('apply');
    expect(routeOfChange({ policy: 'request', self: true })).toBe('request');
    expect(routeOfChange({ policy: 'hr_only', self: true })).toBe('refuse');
    expect(routeOfChange({ policy: 'hr_only', self: false })).toBe('apply');
  });
});

describe('the request state machine', () => {
  it('goes draft → submitted → returned → submitted → applied, and nothing leaves a final state', () => {
    expect(nextState('draft', 'submit')).toBe('submitted');
    expect(nextState('submitted', 'return')).toBe('returned');
    expect(nextState('returned', 'submit')).toBe('submitted');
    expect(nextState('submitted', 'apply')).toBe('applied');
    for (const state of ['applied', 'rejected', 'withdrawn'] as const) {
      for (const event of ['submit', 'return', 'apply', 'reject', 'withdraw'] as const) expect(nextState(state, event)).toBeNull();
    }
  });

  it('is withdrawn only while undecided, and decided only when submitted', () => {
    expect(nextState('returned', 'withdraw')).toBe('withdrawn');
    expect(nextState('returned', 'apply')).toBeNull();
    expect(nextState('draft', 'reject')).toBeNull();
    expect(REQUEST_STATES.filter(isOpen)).toEqual(['draft', 'submitted', 'returned']);
    expect(REQUEST_STATES.filter(isEditable)).toEqual(['draft', 'returned']);
  });
});

const schema = (version: number): PackDataSchema => ({
  group: 'address',
  version,
  fields: [{ code: 'municipality', labelKey: 'huvela.test.municipality', type: 'code' }, { code: 'postcode', labelKey: 'huvela.test.postcode', type: 'text' }],
  check: () => [],
  upgrade: (from, data) => (from === 1 ? { municipality: data.city_code ?? null, postcode: data.postcode ?? null } : { ...data }),
});

describe('pack fields', () => {
  it('requires what the packs of the Person\'s relationships declare, each pack once', () => {
    const br = { pack: 'br', packData: [schema(2)], requiredFields: [{ trigger: 'relationship_confirmation', group: 'address' as const, fields: ['municipality', 'unknown'] }] };
    const other = { pack: 'xx', packData: [], requiredFields: [] };
    expect(requiredPackFields('address', [br, other, br])).toEqual({ br: ['municipality'] });
    expect(requiredPackFields('contact', [br])).toEqual({});
  });

  it('names the required pack fields a row lacks', () => {
    expect(missingPackFields({ br: { version: 2, data: { municipality: ' ' } } }, { br: ['municipality'], pt: ['district'] })).toEqual([['br', 'municipality'], ['pt', 'district']]);
    expect(missingPackFields({ br: { version: 2, data: { municipality: '3550308' } } }, { br: ['municipality'] })).toEqual([]);
  });

  it('upgrades data written with an older schema version, and leaves current data alone', () => {
    expect(upgradePackData({ version: 1, data: { city_code: '3550308', postcode: '01000-000' } }, schema(2))).toEqual({ version: 2, data: { municipality: '3550308', postcode: '01000-000' } });
    expect(upgradePackData({ version: 2, data: { municipality: '1' } }, schema(2))).toEqual({ version: 2, data: { municipality: '1' } });
  });
});
