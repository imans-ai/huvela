/**
 * The `development` group's share of the demo story: the employee persona's own plan with actions
 * of several kinds (one overdue, owned by the manager), a plan proposed from a released result, and
 * a plan the manager activated for a plant operator without a user account. Loaded as the
 * development middleware loads it (the cast answers the people port), with the seeds of the kernel,
 * `org`, `people`, `competencies` and `performance` only.
 */
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { performanceDevelopmentAction, performanceDevelopmentObjective, performanceDevelopmentPlan } from '../../../server/areas/performance/schema';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDemoDefaults } from '../../support/demo';
import { type TestContext, createTestContext } from '../../support';

let t: TestContext;
let s: ReturnType<typeof bindStory>;

beforeAll(async () => {
  registerProcessingDeclarations(privacyDeclarations);
  registerDemoDefaults();
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const upToPeople = demoSeeds.findIndex(entry => entry.module === 'people');
  const seeds = demoSeeds.filter((entry, index) => index <= upToPeople || entry.module === 'competencies' || entry.module === 'performance');
  const loaded = await loadDemo(ctx, { seeds });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
}, 600_000);

const plans = () => t.db.select().from(performanceDevelopmentPlan).where(eq(performanceDevelopmentPlan.organizationId, t.organization.id));

describe('the demo\'s Development Plans', () => {
  it('give the employee persona an active plan of their own, with an overdue action owned by the manager', async () => {
    const own = (await plans()).find(row => row.personId === s.persona('employee').personId);
    expect(own).toMatchObject({ state: 'active', draftedBy: 'person' });
    const actions = await t.db.select().from(performanceDevelopmentAction).where(eq(performanceDevelopmentAction.planId, own!.id));
    expect(actions.map(row => [row.kind, row.state, row.ownerKind]).sort()).toEqual([
      ['course', 'in_progress', 'person'],
      ['practice', 'not_started', 'manager'],
      ['reading', 'done', 'person'],
    ]);
  });

  it('include a plan proposed from a released result, and one activated for a worker without a user account', async () => {
    const rows = await plans();
    const objectives = await t.db.select().from(performanceDevelopmentObjective).where(eq(performanceDevelopmentObjective.organizationId, t.organization.id));
    const fromResult = objectives.filter(row => row.sourceResultVersionId !== null);
    expect(fromResult.length).toBeGreaterThan(0);
    expect(rows.filter(row => fromResult.some(item => item.planId === row.id)).every(row => row.state === 'active')).toBe(true);
    const operator = rows.find(row => row.personId === s.relationship('relationship:operator-3').personId);
    expect(operator).toMatchObject({ state: 'active', draftedBy: 'manager', notSeenByPerson: true });
    expect(rows.find(row => row.personId === s.persona('payroll_analyst').personId)).toMatchObject({ state: 'active', draftedBy: 'person' });
  });
});
