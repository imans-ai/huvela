import { expect, it } from 'vitest';
import { plannerProposals, plans, pools, reviews, successionSettings, talentCard } from '../../../server/areas/succession';
import { moduleDefaults, privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDefaults } from '../../../server/kernel/seeding';
import { createTestContext, grantFor } from '../../support';

it('loads the fictional succession bench, pool, closed review and planner intake', async () => {
  registerProcessingDeclarations(privacyDeclarations);
  const t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const upToPeople = demoSeeds.findIndex(entry => entry.module === 'people');
  // Only the Succession seed and the cast/structure seeds it uses to build its records.
  const seeds = demoSeeds.filter((entry, index) => index <= upToPeople || entry.module === 'succession')
    .map(entry => entry.module === 'succession' && entry.demo ? { ...entry, demo: { ...entry.demo, dependsOn: ['access', 'org', 'people'] } } : entry);
  for (const { module, defaults } of moduleDefaults) {
    if (seeds.some(entry => entry.module === module)) registerDefaults(module, defaults);
  }
  const loaded = await loadDemo(ctx, { seeds });
  if (loaded.status !== 'loaded') throw new Error(`Succession demo failed: ${JSON.stringify(loaded)}`);
  await grantFor(t, t, { capabilities: ['huvela.succession.read', 'huvela.succession.manage', 'huvela.talent.read', 'huvela.talent.manage'], dataClasses: ['talent'] });
  const benches = await plans(ctx, {});
  expect(benches).toHaveLength(2);
  expect((await successionSettings(ctx, {})).readiness.items.map(row => row.code)).toEqual(['ready_now', 'ready_1_2_years', 'ready_3_plus_years']);
  const viewer = await t.asUser({ id: 'succession-viewer' }, { permissions: ['huvela.succession.read'] });
  await expect(successionSettings(viewer.ctx, {})).rejects.toMatchObject({ code: 'no_access' });
  expect(benches.flatMap(item => item.successors)).toMatchObject([{ state: 'confirmed', readiness: 'ready_1_2_years', emergencyCover: true }]);
  expect((await pools(ctx, {}))[0]?.members.map(row => row.state)).toEqual(['active', 'active', 'active']);
  expect(await reviews(ctx, {})).toMatchObject([{ state: 'closed', discussedCount: 1 }]);
  expect((await plannerProposals(ctx, {})).map(row => row.submission.kind).sort()).toEqual(['exit_risk', 'plan']);
  const cast = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
  expect(await talentCard(ctx, { personId: cast.relationship('relationship:plant-manager').personId })).toMatchObject({ exitRisks: [{ level: 'high' }] });
}, 300_000);
