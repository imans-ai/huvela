/**
 * The `goals` area's share of the demo story: three cycles, the Organization's and the units'
 * goals, the plant team's own goals, and their Goal Updates, through the area's write paths. The
 * goals seed and the seeds it depends on are loaded as the development middleware loads them (the
 * cast answers the people port); the rest of the story is not needed here.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { GOALS_MANAGE, GOALS_USE, collectiveGoals, cycles, goal, goalUpdates, listTemplates, personGoals, rituals, tree } from '../../../server/areas/goals';
import { register as registerAlignment } from '../../../server/composition/goals/alignment';
import { register as registerIndicators } from '../../../server/composition/goals/indicators';
import { moduleDefaults, privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { type DemoSeedEntry, loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDefaults } from '../../../server/kernel/seeding';
import { type TestContext, createTestContext, grantFor } from '../../support';

/** The goals seed with every seed it needs, directly or through another. */
function goalsWithDependencies(): DemoSeedEntry[] {
  const byModule = new Map(demoSeeds.map(entry => [entry.module, entry]));
  const needed = new Set<string>();
  const visit = (module: string) => {
    if (needed.has(module)) return;
    needed.add(module);
    for (const dependency of byModule.get(module)?.demo?.dependsOn ?? []) visit(dependency);
  };
  visit('goals');
  return demoSeeds.filter(entry => needed.has(entry.module));
}

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;

beforeAll(async () => {
  for (const { module, defaults } of moduleDefaults) {
    if (defaults) registerDefaults(module, defaults);
  }
  registerAlignment();
  registerIndicators();
  registerProcessingDeclarations(privacyDeclarations);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, { seeds: goalsWithDependencies() });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
  await grantFor(t, t, { capabilities: [GOALS_USE, GOALS_MANAGE], dataClasses: ['directory', 'employment', 'performance'] });
}, 300_000);

describe('the demo\'s goals', () => {
  it('holds two meetings with a recorded Initiative and hides the confidential goal from an ordinary Steward', async () => {
    const meetings = await rituals(ctx, { cycleId: s.id('goals:cycle:year') });
    expect(meetings.map(({ kind }) => kind)).toEqual(['follow_up', 'review']);
    expect(meetings[1]?.decisions).toHaveLength(1);
    expect((await goal(ctx, { goalId: s.id('goals:goal:fabrica-refugo') })).initiatives).toEqual([expect.objectContaining({ origin: 'ritual_decision' })]);
    await expect(goal(ctx, { goalId: s.id('goals:goal:revisao-interna') })).rejects.toMatchObject({ code: 'not_found' });
  });
  it('offers two templates and gives the recent hire two drafts for review', async () => {
    const templates = await listTemplates(ctx, {});
    expect(templates).toHaveLength(2);
    const hire = s.relationship('relationship:recent-hire-on-trial');
    const drafts = await personGoals(ctx, { personId: hire.personId });
    expect(drafts.map(row => row.title).sort()).toEqual(templates.map(({ definition }) => definition.title).sort());
    expect(drafts.every(row => row.state === 'draft')).toBe(true);
  });
  it('runs the year, its Q4 child and the plant half-year alongside the closed award cycle', async () => {
    const all = await cycles(ctx, {});
    expect(all.map(item => item.id).sort()).toEqual(['year', 'q4', 'plant-h2', 'award-demo'].map(key => s.id(`goals:cycle:${key}`)).sort());
    const q4 = all.find(item => item.id === s.id('goals:cycle:q4'))!;
    expect(q4.parentId).toBe(s.id('goals:cycle:year'));
    expect((await tree(ctx, { cycleId: q4.id })).nodes).toMatchObject([
      { id: s.id('goals:goal:empresa-q4-turnos'), depth: 0 },
      { id: s.id('goals:goal:producao-q4-turnos'), depth: 1 },
    ]);
    expect(q4.settings.approval).toBe('on_activation_and_change');
  });

  it('hold the Organization\'s and the units\' goals of the year, active, measured only where an update gave a value', async () => {
    const cards = await collectiveGoals(ctx, { cycleId: s.id('goals:cycle:year') });
    const ids = cards.map(card => card.id);
    for (const key of ['receita', 'refugo-plantas', 'seguranca', 'fabrica-refugo', 'comercial-receita', 'europa-receita', 'pessoas-integracao', 'tecnologia-sistemas']) {
      expect(ids).toContain(s.id(`goals:goal:${key}`));
    }
    expect(cards.every(card => card.state === 'active')).toBe(true);
    expect(cards.find(card => card.id === s.id('goals:goal:comercial-receita'))!.progress).toEqual({ value: null, coverage: 0 });
    const qualitative = cards.find(card => card.id === s.id('goals:goal:seguranca'))!;
    expect(qualitative.hasKeyResults).toBe(false);
    const restricted = cards.find(card => card.id === s.id('goals:goal:tecnologia-sistemas'))!;
    expect(restricted.visibility).toBe('restricted');
  });

  it('give the plant operator a goal from his coordinator and one of his own, and the coordinator a Contributor', async () => {
    const operator = s.relationship('relationship:operator');
    const own = await personGoals(ctx, { personId: operator.personId });
    expect(own.map(card => card.id)).toEqual(expect.arrayContaining([s.id('goals:goal:operador-retrabalho'), s.id('goals:goal:operador-trilha')]));
    const detail = await goal(ctx, { goalId: s.id('goals:goal:coordenadora-paradas') });
    expect(detail.contributors.map(item => item.relationshipId)).toEqual([s.relationship('relationship:maintenance-coordinator').id]);
    const drafts = await goal(ctx, { goalId: s.id('goals:goal:coordenadora-q4-turnos') });
    expect(drafts.state).toBe('draft');
  });

  it('carry Goal Updates: a deep history with a correction and one recorded for the owner, a goal at risk, a Stale one, and an unknown week', async () => {
    const rework = await goalUpdates(ctx, { goalId: s.id('goals:goal:operador-retrabalho') });
    expect(rework.status).toBe('on_track');
    expect(rework.updates.filter(update => update.supersedesId !== null)).toHaveLength(1);
    expect(rework.updates.filter(update => update.onBehalfOf !== null)).toHaveLength(1);
    const reworkGoal = await goal(ctx, { goalId: s.id('goals:goal:operador-retrabalho') });
    expect(reworkGoal.progress?.value).toBeGreaterThan(0);
    expect((await goal(ctx, { goalId: s.id('goals:goal:coordenadora-paradas') })).status).toBe('at_risk');
    expect((await goal(ctx, { goalId: s.id('goals:goal:analista-folha-conferencia') })).stale).toBe(true);
    const scrap = await goal(ctx, { goalId: s.id('goals:goal:refugo-plantas') });
    expect(scrap.keyResults[0]!.measure).toMatchObject({ progress: 0 });
    expect(scrap.keyResults[0]!.measure!.attainment).toBeLessThan(0);
    const inspections = (await goal(ctx, { goalId: s.id('goals:goal:fabrica-refugo') })).keyResults[1]!.measure!;
    expect(inspections.coverage).toBeLessThan(1);
  });
});
