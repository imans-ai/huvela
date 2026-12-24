import { expect, it } from 'vitest';
import { benefitPrograms, elections } from '../../../server/areas/compensation';
import { demo } from '../../../server/areas/compensation/rewards/demo';
import { moduleDefaults, privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDefaults } from '../../../server/kernel/seeding';
import { createTestContext, grantFor } from '../../support';

it('loads the fictional annual window and five Benefit Elections through the entry point', async () => {
  registerProcessingDeclarations(privacyDeclarations);
  for (const entry of moduleDefaults) registerDefaults(entry.module, entry.defaults);
  const t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const dependencies = ['structure', 'rules', 'catalog', 'documents', 'approvals', 'access', 'org', 'people', 'benefits'];
  const needed = new Set<string>();
  function visit(name: string) {
    if (needed.has(name)) return;
    needed.add(name);
    demoSeeds.find(entry => entry.module === name)?.demo?.dependsOn.forEach(visit);
  }
  dependencies.forEach(visit);
  const seeds = demoSeeds.map(entry => entry.module === 'compensation'
    ? { ...entry, demo: { ...demo, dependsOn: dependencies } }
    : needed.has(entry.module) ? entry : { module: entry.module, demo: null });
  expect((await loadDemo(ctx, { seeds })).status).toBe('loaded');
  await grantFor(t, t, { capabilities: ['huvela.benefit_choices.manage'], dataClasses: ['compensation'] });
  expect((await benefitPrograms(ctx, {})).map(({ name }) => name)).toEqual(['Taruvel Flex']);
  const rows = await elections(ctx, {});
  expect(rows).toHaveLength(5);
  expect(new Set(rows.map(({ windowId }) => windowId)).size).toBe(1);
  expect(rows.map(({ details }) => details?.state)).toContain('enrolled');
}, 180_000);
