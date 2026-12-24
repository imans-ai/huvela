/**
 * The demo share of the `rosters` group and of Overtime Authorisations, loaded with the story's
 * seeds that `worktime` needs, as the development middleware runs them: the Manaus production
 * roster published twice, the second time with late changes; the maintenance standby nights; the
 * worker's own roster.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { overtimeAuthorisations, roster, rosterVersions, rosters } from '../../../server/areas/worktime';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { type DemoSeedEntry, loadDemo } from '../../../server/demo/runner';
import { registerDemoDefaults } from '../../support/demo';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { PERSONA_USER_PREFIX } from '../../../server/kernel/access';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { type TestContext, createTestContext, grantFor } from '../../support';

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;
/** A time specialist whose Grant covers every Legal Entity, planning and viewing time. */
let planner: Context;

/** The seed of a module and of every module it depends on, so the story loads only what the module needs. */
function seedsUpTo(module: string): readonly DemoSeedEntry[] {
  const wanted = new Set<string>();
  const visit = (name: string) => {
    if (wanted.has(name)) return;
    wanted.add(name);
    for (const dependency of demoSeeds.find(entry => entry.module === name)?.demo?.dependsOn ?? []) visit(dependency);
  };
  visit(module);
  return demoSeeds.filter(entry => wanted.has(entry.module));
}

beforeAll(async () => {
  registerDemoDefaults();
  registerProcessingDeclarations(privacyDeclarations);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, { seeds: seedsUpTo('worktime') });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
  const capabilities = ['huvela.rosters.plan', 'huvela.rosters.publish', 'huvela.time.view'];
  const user = await t.asUser({ id: 'demo-roster-planner' }, { permissions: capabilities });
  await grantFor(t, user, { capabilities });
  planner = createContext({ host: { session: user.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
}, 900_000);

describe('the loaded demo', () => {
  it('holds the production roster in its second version, with late changes, and the standby roster', async () => {
    const list = await rosters(planner, {});
    const production = list.find(item => item.id === s.id('worktime:roster:production'));
    expect(production).toMatchObject({ currentNumber: 2, unpublished: false });
    expect(list.find(item => item.id === s.id('worktime:roster:maintenance'))).toMatchObject({ currentNumber: 1 });
    const versions = await rosterVersions(planner, { rosterId: production!.id });
    expect(versions.map(version => version.number)).toEqual([2, 1]);
    expect(versions[0]!.changes.some(change => change.late)).toBe(true);
    expect(versions[0]!.findings).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'late_roster_change' })]));
    const grid = await roster(planner, { rosterId: production!.id });
    expect(grid.rows.length).toBeGreaterThan(1);
    expect(grid.templates.length).toBeGreaterThan(0);
  });

  it('holds Overtime Authorisations the specialist sees', async () => {
    expect((await overtimeAuthorisations(planner, { lens: 'time' })).length).toBeGreaterThan(0);
  });

  it('shows Cláudia her São Paulo team roster and an overtime request', async () => {
    const admin = await t.asUser({ id: `${PERSONA_USER_PREFIX}administrator` }, { permissions: 'all' });
    const as = createContext({ host: { session: admin.session, database: { driver: 'pglite', db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    const id = s.id('worktime:roster:people');
    expect(await rosters(as, {})).toContainEqual(expect.objectContaining({ id, currentNumber: 1, members: 3 }));
    expect((await roster(as, { rosterId: id })).days).toHaveLength(28);
    expect(await overtimeAuthorisations(as, { lens: 'team' })).toContainEqual(expect.objectContaining({ id: s.id('worktime:overtime:people-payroll') }));
  });
});
