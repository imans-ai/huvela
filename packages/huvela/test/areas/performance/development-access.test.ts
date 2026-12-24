/**
 * Access cases of Development Plans, as data ("Access matrix": the Development Plan row). For each
 * viewer: what `planFor` returns of one Person's active plan with an action owned by a named mentor
 * and one that is not.
 *
 * - The Person reads everything; their manager today reads the plan; HR with a Grant carrying
 *   `performance` reads it; the administrator (a Grant over everyone, every class) reads it as HR.
 * - A named mentor reads their own action and the objective it serves, nothing else.
 * - A manager higher up, a former manager after a change of reporting line and a colleague read
 *   nothing (`not_found`).
 *
 * The matrix of the route: HR reaches a plan only through a Grant over the Legal Entity of the
 * relationship it is placed under; another Organization gets nothing.
 */
import { describe, expect, it } from 'vitest';
import { PERFORMANCE_PARTICIPATE, acceptPlan, draftPlan, planFor, saveAction, saveObjective, teamPlans } from '../../../server/areas/performance';
import { defaults as performanceDefaults } from '../../../server/areas/performance/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import type { Id } from '../../../server/kernel/ids';
import { registerDefaults } from '../../../server/kernel/seeding';
import planRoute from '../../../server/api/huvela/ui/performance/development/people/[personId].get';
import { type TestContext, describeAccessCases, linkFor, testLegalEntities } from '../../support';
import { SINCE, type World, world } from './world';

registerDefaults('access', accessDefaults);
registerDefaults('performance', performanceDefaults);

const TITLE = 'PLAN-TITLE-MARKER';

/** The subject drafts their own plan, signed in as themself. */
async function planOf(t: TestContext, personId: Id): Promise<Id> {
  const user = await t.asUser({ id: `development-subject-${personId}` }, { permissions: [PERFORMANCE_PARTICIPATE] as never });
  await linkFor(t, user, personId);
  return (await draftPlan(user.ctx, { title: TITLE })).id;
}

describeAccessCases({
  name: 'GET /api/huvela/ui/performance/development/people/[personId]',
  route: planRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: legalEntityId!, start: SINCE });
    await planOf(t, subject.personId);
    return { params: { personId: subject.personId } };
  },
  population: {
    capability: 'huvela.performance.view',
    arrange: async (t, subject) => {
      await planOf(t, subject.personId);
      return { request: { params: { personId: subject.personId } }, markers: [TITLE] };
    },
  },
});

interface Arranged {
  readonly w: World;
  readonly mentor: TestContext;
  readonly colleague: TestContext;
}

async function arranged(): Promise<Arranged> {
  const w = await world();
  const mentor = await w.member('Márcio Mentor');
  const colleague = (await w.member('Carla Colega')).user!;
  const plan = await draftPlan(w.ana.user!.ctx, { title: 'PLAN' });
  const served = await saveObjective(w.ana.user!.ctx, { planId: plan.id, kind: 'text', text: 'SERVED-OBJECTIVE' });
  await saveObjective(w.ana.user!.ctx, { planId: plan.id, kind: 'text', text: 'OTHER-OBJECTIVE' });
  await saveAction(w.ana.user!.ctx, { planId: plan.id, kind: 'mentoring', title: 'MENTOR-ACTION', ownerKind: 'mentor', ownerPersonId: mentor.personId, objectiveId: served.id });
  await saveAction(w.ana.user!.ctx, { planId: plan.id, kind: 'reading', title: 'OTHER-ACTION' });
  return { w, mentor: mentor.user!, colleague };
}

type Expectation
  = | { readonly reach: 'not_found' }
    | { readonly reach: 'person' | 'manager' | 'hr' | 'mentor'; readonly sees: readonly string[]; readonly hidden: readonly string[] };

const EVERYTHING = ['PLAN', 'SERVED-OBJECTIVE', 'OTHER-OBJECTIVE', 'MENTOR-ACTION', 'OTHER-ACTION'];

/** The cases: who views, and what they get. */
const CASES: readonly { readonly viewer: string; readonly as: (a: Arranged) => TestContext; readonly expect: Expectation }[] = [
  { viewer: 'the Person', as: a => a.w.ana.user!, expect: { reach: 'person', sees: EVERYTHING, hidden: [] } },
  { viewer: 'the manager today', as: a => a.w.manager.user!, expect: { reach: 'manager', sees: EVERYTHING, hidden: [] } },
  { viewer: 'HR with a Grant', as: a => a.w.hr.user!, expect: { reach: 'hr', sees: EVERYTHING, hidden: [] } },
  { viewer: 'the administrator (a Grant over everyone, every class)', as: a => a.w.t, expect: { reach: 'hr', sees: EVERYTHING, hidden: [] } },
  { viewer: 'the named mentor', as: a => a.mentor, expect: { reach: 'mentor', sees: ['PLAN', 'SERVED-OBJECTIVE', 'MENTOR-ACTION'], hidden: ['OTHER-OBJECTIVE', 'OTHER-ACTION'] } },
  { viewer: 'the second-level manager', as: a => a.w.chief.user!, expect: { reach: 'not_found' } },
  { viewer: 'a colleague with no rule over it', as: a => a.colleague, expect: { reach: 'not_found' } },
];

describe('access cases of a Development Plan', () => {
  for (const entry of CASES) {
    it(`${entry.viewer}: ${entry.expect.reach}`, async () => {
      const a = await arranged();
      const viewer = entry.as(a);
      if (entry.expect.reach === 'not_found') {
        await expect(planFor(viewer.ctx, { personId: a.w.ana.personId })).rejects.toMatchObject({ code: 'not_found' });
        return;
      }
      const seen = await planFor(viewer.ctx, { personId: a.w.ana.personId });
      expect(seen.lens).toBe(entry.expect.reach);
      const text = JSON.stringify(seen);
      for (const marker of entry.expect.sees) expect(text).toContain(marker);
      for (const marker of entry.expect.hidden) expect(text).not.toContain(marker);
    });
  }

  it('a former manager reads nothing after a change of reporting line; the new one reads the plan', async () => {
    const a = await arranged();
    a.w.t.people.addRelationship({ relationshipId: a.w.ana.relationshipId, personId: a.w.ana.personId, legalEntityId: a.w.legalEntityId, start: SINCE, managerId: a.w.chief.relationshipId });
    await expect(planFor(a.w.manager.user!.ctx, { personId: a.w.ana.personId })).rejects.toMatchObject({ code: 'not_found' });
    expect((await planFor(a.w.chief.user!.ctx, { personId: a.w.ana.personId })).lens).toBe('manager');
  });

  it('keeps an unaccepted draft with its author after a management change', async () => {
    const w = await world();
    const draft = await draftPlan(w.manager.user!.ctx, { personId: w.ana.personId, title: 'PRIVATE-DRAFT' });
    await saveObjective(w.manager.user!.ctx, { planId: draft.id, kind: 'text', text: 'PRIVATE-OBJECTIVE' });
    expect((await planFor(w.manager.user!.ctx, { personId: w.ana.personId })).draft?.id).toBe(draft.id);

    w.t.people.addRelationship({ relationshipId: w.ana.relationshipId, personId: w.ana.personId, legalEntityId: w.legalEntityId, start: SINCE, managerId: w.chief.relationshipId });
    await expect(planFor(w.manager.user!.ctx, { personId: w.ana.personId })).rejects.toMatchObject({ code: 'not_found' });
    expect(JSON.stringify(await planFor(w.chief.user!.ctx, { personId: w.ana.personId }))).not.toContain('PRIVATE-DRAFT');
    expect(JSON.stringify(await teamPlans(w.chief.user!.ctx, {}))).not.toContain('PRIVATE-DRAFT');
    await expect(saveObjective(w.chief.user!.ctx, { planId: draft.id, kind: 'text', text: 'Changed' })).rejects.toMatchObject({ code: 'not_found' });
    expect((await planFor(w.ana.user!.ctx, { personId: w.ana.personId })).draft?.id).toBe(draft.id);
    expect((await planFor(w.hr.user!.ctx, { personId: w.ana.personId })).draft?.id).toBe(draft.id);
    await acceptPlan(w.ana.user!.ctx, { planId: draft.id }, { expectedVersion: draft.version });
    expect((await planFor(w.chief.user!.ctx, { personId: w.ana.personId })).active?.id).toBe(draft.id);
  });
});
