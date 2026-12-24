/**
 * The Read Confirmation's share of the demo story: the plant's safety rule with a linked policy,
 * addressed to the Manaus plant, with every state on the production coordinator's team;
 * Maintenance's routine under ten people, with the plain list; Lisbon's opened detail off. Loaded
 * with the cast people port, through the entry points.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { feed, myConfirmations, teamConfirmations } from '../../../server/areas/intranet';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { type TestContext, createTestContext } from '../../support';
import { registerDemoDefaults } from '../../support/demo';
import { privacyDeclarations } from '../../../server/composition';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';

function as(t: TestContext, user: TestContext) {
  const host = { session: user.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  return createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
}

describe('the Read Confirmation demo', () => {
  beforeAll(registerDemoDefaults);
  beforeAll(() => registerProcessingDeclarations(privacyDeclarations));
  it('shows every state of the Follow-up List on the coordinator’s team', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const wanted = new Set<string>(['intranet']);
    for (let grew = true; grew;) {
      grew = false;
      for (const entry of demoSeeds) {
        if (!wanted.has(entry.module) || !entry.demo) continue;
        for (const module of entry.demo.dependsOn) {
          if (!wanted.has(module)) {
            wanted.add(module);
            grew = true;
          }
        }
      }
    }
    const loaded = await loadDemo(as(t, t), { seeds: demoSeeds.filter(entry => wanted.has(entry.module)) });
    expect(loaded.status).toBe('loaded');
    const s = bindStory(story, { organizationId: t.organization.id, anchor: (loaded as { anchor: never }).anchor });

    const manager = as(t, await t.asUser({ id: 'demo-persona:manager', name: 'Coordenação' }, { permissions: ['huvela.intranet.view', 'huvela.team.use', 'huvela.intranet.attest'] }));
    const rule = s.id('intranet:announcement:regras-linha');
    const team = await teamConfirmations(manager, {});
    expect(team.announcements.map(item => item.id)).toContain(rule);
    const list = (await teamConfirmations(manager, { publicationId: rule })).list!;
    expect(list.detail).toBe(true);
    // The plant's policy is linked when the documents seed stored it (it needs the audience seed first).
    if (list.policyLinked) expect(list.people.every(person => person.acceptance !== null)).toBe(true);
    const shown = new Set(list.people.map(person => person.qualifier ?? person.state));
    for (const state of ['confirmed', 'opened_not_confirmed', 'not_opened', 'told_in_person', 'no_sign_in']) expect(shown).toContain(state);

    const lockout = (await teamConfirmations(manager, { publicationId: s.id('intranet:announcement:bloqueio') })).list!;
    expect(lockout.detail).toBe(false);

    // The employee persona has the rule to confirm, with the notice on the feed card.
    const employee = as(t, await t.asUser({ id: 'demo-persona:employee', name: 'Operador' }, { permissions: ['huvela.intranet.view', 'huvela.self.use'] }));
    expect((await myConfirmations(employee, {})).pending.map(item => item.publicationId)).toContain(rule);
    const page = await feed(employee, {});
    expect(page.confirmations.find(card => card.id === rule)?.confirmation).toMatchObject({ state: 'pending', shared: true });
  }, 300_000);
});
