/**
 * The shared access cases of the agenda routes: the Host denies a session without the route's
 * Permission, and nothing of one Organization is served to another. Who sees what about a person on
 * the calendar is in `agenda.test.ts`, through the entry point.
 */
import { expect } from 'vitest';
import itemsRoute from '../../../server/api/huvela/ui/agenda/items.get';
import removeMarkRoute from '../../../server/api/huvela/ui/agenda/marks/[markId]/remove.post';
import markRoute from '../../../server/api/huvela/ui/agenda/marks.post';
import removeItemRoute from '../../../server/api/huvela/ui/agenda/organization-items/[id]/remove.post';
import organizationItemsRoute from '../../../server/api/huvela/ui/agenda/organization-items.get';
import saveItemRoute from '../../../server/api/huvela/ui/agenda/organization-items.post';
import responsibilitiesRoute from '../../../server/api/huvela/ui/agenda/responsibilities.get';
import setResponsibilityRoute from '../../../server/api/huvela/ui/agenda/responsibilities.post';
import { markItem, saveOrganizationItem } from '../../../server/kernel/agenda';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, describeAccessCases, testLegalEntities } from '../../support';

/** `TEST_NOW` is 2026-11-14; the item falls due three days later. */
const DUE = LocalDate.parse('2026-11-17');

async function arrangeItem(t: TestContext): Promise<{ legalEntityId: Id; itemId: Id; version: number }> {
  const [legalEntityId] = await testLegalEntities(t, 1);
  const item = await saveOrganizationItem(t.ctx, {
    legalEntityId: legalEntityId!,
    title: 'Conferir o fechamento do ponto',
    kind: 'task',
    schedule: { kind: 'once', date: DUE },
    activeFrom: LocalDate.parse('2026-11-01'),
  });
  return { legalEntityId: legalEntityId!, itemId: item.id, version: item.version };
}

const markBody = (legalEntityId: Id, itemId: Id) => ({
  legalEntityId, family: 'organization', key: `organization.${itemId}:${DUE}`, due: DUE, completion: 'done', note: 'Conferido',
});

describeAccessCases({
  name: 'GET /api/huvela/ui/agenda/items',
  route: itemsRoute,
  arrange: async (t) => {
    await arrangeItem(t);
    return { query: { from: '2026-11-01', to: '2026-11-30' } };
  },
  anotherOrganization: (response) => {
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ items: [], legalEntities: [] });
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/agenda/responsibilities',
  route: responsibilitiesRoute,
  arrange: async t => ({ query: { legalEntityId: (await arrangeItem(t)).legalEntityId } }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/agenda/responsibilities',
  route: setResponsibilityRoute,
  arrange: async t => ({
    method: 'POST',
    body: { legalEntityId: (await arrangeItem(t)).legalEntityId, family: 'organization', from: '2026-11-01', holder: { kind: 'profile', profile: 'hr_generalist' } },
    headers: { 'if-match': '"0"' },
  }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/agenda/organization-items',
  route: organizationItemsRoute,
  arrange: async t => ({ query: { legalEntityId: (await arrangeItem(t)).legalEntityId } }),
  anotherOrganization: (response) => {
    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/agenda/organization-items',
  route: saveItemRoute,
  arrange: async t => ({
    method: 'POST',
    body: { legalEntityId: (await arrangeItem(t)).legalEntityId, title: 'Outro item', kind: 'task', schedule: { kind: 'once', date: '2026-11-20' }, activeFrom: '2026-11-01' },
    headers: { 'idempotency-key': 'agenda-route-test' },
  }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/agenda/organization-items/[id]/remove',
  route: removeItemRoute,
  arrange: async (t) => {
    const { itemId, version } = await arrangeItem(t);
    return { method: 'POST', params: { id: itemId }, body: {}, headers: { 'if-match': `"${version}"` } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/agenda/marks',
  route: markRoute,
  arrange: async (t) => {
    const { legalEntityId, itemId } = await arrangeItem(t);
    return { method: 'POST', body: markBody(legalEntityId, itemId), headers: { 'idempotency-key': 'agenda-mark-route-test' } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/agenda/marks/[markId]/remove',
  route: removeMarkRoute,
  arrange: async (t) => {
    const { legalEntityId, itemId } = await arrangeItem(t);
    const mark = await markItem(t.ctx, { ...markBody(legalEntityId, itemId), completion: 'done' });
    return { method: 'POST', params: { markId: mark.id }, body: { reason: 'Marcado por engano' }, headers: { 'if-match': `"${mark.version}"` } };
  },
});
