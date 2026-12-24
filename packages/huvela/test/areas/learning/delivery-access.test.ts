import { expect } from 'vitest';
import assignments from '../../../server/api/huvela/ui/learning/assignments.get';
import enrolmentRoute from '../../../server/api/huvela/ui/learning/enrolment.get';
import mine from '../../../server/api/huvela/ui/learning/my-learning.get';
import relationships from '../../../server/api/huvela/ui/learning/my-relationships.get';
import requests from '../../../server/api/huvela/ui/learning/requests.get';
import team from '../../../server/api/huvela/ui/learning/team-learning.get';
import { assign, enrol, publishItemVersion, saveItem } from '../../../server/areas/learning';
import { newId } from '../../../server/kernel/ids';
import { privacy } from '../../../server/areas/learning/privacy';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, describeAccessCases, grantFor, linkFor, testLegalEntities } from '../../support';

registerProcessingDeclarations(privacy.map(declaration => ({ module: 'learning', declaration })));

const empty = ({ status, body }: { status: number; body: unknown }) => {
  expect([200, 403]).toContain(status);
  if (status === 200) expect(body).toEqual([]);
};
const start = LocalDate.parse('2026-10-01');
async function course(t: TestContext) {
  const draft = await saveItem(t.ctx, { code: 'quality', definition: { title: 'Quality', activities: [{ key: 'main', kind: 'link', required: true }] } });
  await publishItemVersion(t.ctx, { itemId: draft.id });
  await grantFor(t, t, { capabilities: ['huvela.learning.manage'], dataClasses: ['development'] });
  return draft.id;
}

for (const [name, route, capability] of [
  ['assignments', assignments, 'huvela.learning.view'], ['team-learning', team, 'huvela.learning.team'],
] as const) {
  describeAccessCases({
    name: `GET learning/${name}`, route, arrange: async () => ({ query: {} }), anotherOrganization: empty,
    population: { capability, expect: 'absent', async arrange(t, subject) {
      const itemId = await course(t);
      const row = await assign(t.ctx, { relationshipId: subject.relationshipId, target: { kind: 'item', id: itemId }, origin: 'administrator', originRef: newId() });
      return { request: { query: {} }, markers: [row.id] };
    } },
  });
}

describeAccessCases({ name: 'GET learning/my-learning', route: mine, arrange: async (t) => {
  const [legalEntityId] = await testLegalEntities(t, 1);
  const worker = t.people.addRelationship({ name: 'Worker', legalEntityId: legalEntityId!, start });
  const itemId = await course(t);
  await assign(t.ctx, { relationshipId: worker.relationshipId, target: { kind: 'item', id: itemId }, origin: 'administrator', originRef: newId() });
  await linkFor(t, t, worker.personId);
  return { query: {} };
}, anotherOrganization: empty });

describeAccessCases({ name: 'GET learning/enrolment', route: enrolmentRoute, arrange: async (t) => {
  const [legalEntityId] = await testLegalEntities(t, 1);
  const worker = t.people.addRelationship({ name: 'Worker', legalEntityId: legalEntityId!, start });
  const row = await enrol(t.ctx, { relationshipId: worker.relationshipId, itemId: await course(t) });
  await linkFor(t, t, worker.personId);
  return { query: { enrolmentId: row.id } };
}, anotherOrganization: ({ status }) => { expect([403, 404]).toContain(status); } });

describeAccessCases({ name: 'GET learning/requests', route: requests, arrange: async () => ({ query: {} }), anotherOrganization: empty });

describeAccessCases({ name: 'GET learning/my-relationships', route: relationships, arrange: async (t) => {
  const [legalEntityId] = await testLegalEntities(t, 1);
  const worker = t.people.addRelationship({ name: 'Worker', legalEntityId: legalEntityId!, start });
  await linkFor(t, t, worker.personId);
  return { query: {} };
}, anotherOrganization: empty });
