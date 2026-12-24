/**
 * The pure part of the access screens: the gate rule, and how the profile and Grant forms become
 * route input. The catalogue, the coherence rule and the Grants list are in
 * `access-catalogue.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { type MyAccess, grantInput, grantState, mayUse, profileFormState, profileInput, spansEntities, stageOpens } from '../../app/kernel/access/forms';

const access = (overrides: Partial<MyAccess> = {}): MyAccess => ({
  userId: 'user-1',
  person: null,
  stage: null,
  stageCapabilities: null,
  managesSomeone: false,
  grants: [],
  grantCapabilities: [],
  grantOnly: ['huvela.people.merge'],
  canClaim: false,
  canBreakGlass: false,
  demo: false,
  ...overrides,
});

describe('the gate', () => {
  const can = (code: string) => code !== 'huvela.org.manage';

  it('needs the Host Permission and a rule that can reach someone', () => {
    expect(mayUse(undefined, 'huvela.people.view', can)).toBe(false);
    expect(mayUse(access(), 'huvela.people.view', can)).toBe(false);
    expect(mayUse(access({ grantCapabilities: ['huvela.people.view'] }), 'huvela.people.view', can)).toBe(true);
    expect(mayUse(access({ grantCapabilities: ['huvela.org.manage'] }), 'huvela.org.manage', can)).toBe(false);
    expect(mayUse(access({ person: { id: 'p', name: 'Maria' } }), 'huvela.self.use', can)).toBe(true);
  });

  it('never opens a capability that needs a Grant naming it through the self or team rule', () => {
    expect(mayUse(access({ person: { id: 'p', name: 'Maria' }, managesSomeone: true }), 'huvela.people.merge', can)).toBe(false);
    expect(mayUse(access({ grantCapabilities: ['huvela.people.merge'] }), 'huvela.people.merge', can)).toBe(true);
  });

  it('offers a pre-hire or a former worker only what their stage opens, whatever their Grants', () => {
    const maria = { id: 'p', name: 'Maria' };
    const preHire = access({ person: maria, stage: 'pre_hire', stageCapabilities: [], grantCapabilities: ['huvela.people.view'] });
    expect(mayUse(preHire, 'huvela.self.use', can)).toBe(false);
    expect(mayUse(preHire, 'huvela.people.view', can)).toBe(false);
    const former = access({ person: maria, stage: 'former', stageCapabilities: ['huvela.self.use'] });
    expect(mayUse(former, 'huvela.self.use', can)).toBe(true);
    expect(mayUse(former, 'huvela.team.use', can)).toBe(false);
    expect(stageOpens(access({ person: maria, stage: 'worker' }), 'huvela.team.use')).toBe(true);
    expect(stageOpens(undefined, 'huvela.self.use')).toBe(false);
  });
});

describe('the forms', () => {
  it('send a default profile\'s version without name or description, and a note only when written', () => {
    const state = { ...profileFormState(null, 'HR'), description: ' For HR ', capabilities: ['huvela.people.view'], dataClasses: ['directory' as const] };
    expect(profileInput(state, false)).toEqual({ capabilities: ['huvela.people.view'], dataClasses: ['directory'], note: null, name: 'HR', description: 'For HR' });
    expect(profileInput({ ...state, note: ' Why ' }, true)).toEqual({ capabilities: ['huvela.people.view'], dataClasses: ['directory'], note: 'Why' });
  });

  it('send every Legal Entity as null, and empty dates and justification as null', () => {
    const state = { ...grantState(), userId: 'bruno', profileId: 'p-1', everyLegalEntity: true, legalEntityIds: ['le-1'], reason: '  HR  ' };
    expect(grantInput(state)).toEqual({
      userId: 'bruno', profileId: 'p-1', kind: 'standard', legalEntityIds: null, justification: null, from: null, until: null, reason: 'HR',
    });
  });

  it('ask for a justification when the Grant spans Legal Entities', () => {
    expect(spansEntities({ everyLegalEntity: true, legalEntityIds: [] }, 1)).toBe(false);
    expect(spansEntities({ everyLegalEntity: true, legalEntityIds: [] }, 3)).toBe(true);
    expect(spansEntities({ everyLegalEntity: false, legalEntityIds: ['a', 'b'] }, 3)).toBe(true);
  });
});
