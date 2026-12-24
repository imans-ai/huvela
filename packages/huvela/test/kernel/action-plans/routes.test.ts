/**
 * The `action-plans` routes: the shared access cases for a plan and the shared view, with a
 * fake Origin Kind that lets every viewer see its plans, and a command through its route with
 * `If-Match`.
 */
import { describe, expect, it } from 'vitest';
import { addAction, draftPlan, registerOriginKind } from '../../../server/kernel/action-plans';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, describeAccessCases, testLegalEntities } from '../../support';
import listRoute from '../../../server/api/huvela/ui/action-plans/index.get';
import planRoute from '../../../server/api/huvela/ui/action-plans/[planId].get';
import activateRoute from '../../../server/api/huvela/ui/action-plans/[planId]/activate.post';

const ORIGIN = 'example.route_finding';

registerOriginKind({
  code: ORIGIN,
  labelKey: 'huvela.example.finding',
  managePermission: 'huvela.tasks.manage',
  visible: () => true,
  dataClass: 'employment',
  activationGuard: () => null,
  retention: 'example.findings',
  href: row => `/huvela/example/findings/${row.originRef}`,
});

const START = LocalDate.parse('2020-01-02');

async function drafted(t: TestContext) {
  const [legalEntityId] = await testLegalEntities(t, 1);
  const owner = t.people.addRelationship({ name: 'Paula Plan', legalEntityId: legalEntityId!, start: START });
  return draftPlan(t.ctx, { originKind: ORIGIN, originRef: 'route-finding', title: 'Shorten the queue at the canteen', scope: { kind: 'organization' }, ownerPersonId: owner.personId });
}

describeAccessCases({
  name: 'GET /api/huvela/ui/action-plans/[planId]',
  route: planRoute,
  arrange: async t => ({ params: { planId: (await drafted(t)).planId } }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/action-plans',
  route: listRoute,
  arrange: async (t) => {
    await drafted(t);
    return { query: {} };
  },
  anotherOrganization: (response) => {
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ items: [], total: 0 });
  },
});

describe('POST /api/huvela/ui/action-plans/[planId]/activate', () => {
  it('activates with the version sent in If-Match, and answers 409 to a stale one', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const draft = await drafted(t);
    const [legalEntityId] = await testLegalEntities(t, 1);
    const doer = t.people.addRelationship({ name: 'Davi Doer', legalEntityId: legalEntityId!, start: START });
    await addAction(t.ctx, { planId: draft.planId, title: 'Open a second till', ownerPersonId: doer.personId, dueOn: LocalDate.parse('2026-12-01') }, { expectedVersion: draft.version });
    const stale = await t.request(activateRoute, { method: 'POST', params: { planId: draft.planId }, body: {}, headers: { 'if-match': '"1"' } });
    expect(stale).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
    const done = await t.request(activateRoute, { method: 'POST', params: { planId: draft.planId }, body: {}, headers: { 'if-match': '"2"' } });
    expect(done).toMatchObject({ status: 200, body: { planId: draft.planId, state: 'active', version: 3 } });
  });
});
