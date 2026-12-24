import { expect } from 'vitest';
import certificateRoute from '../../../server/api/huvela/ui/learning/certificate.get';
import recordsRoute from '../../../server/api/huvela/ui/learning/records.get';
import rosterRoute from '../../../server/api/huvela/ui/learning/roster.get';
import { changeSession, publishItemVersion, recordAttendance, saveInstructor, saveItem, scheduleSession, sealSession } from '../../../server/areas/learning';
import type { Id } from '../../../server/kernel/ids';
import { Instant, LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, describeAccessCases, testLegalEntities } from '../../support';

const start = LocalDate.parse('2024-01-02');
const view = 'huvela.learning.view';

async function arrangeSession(t: TestContext, subject: { relationshipId: Id; legalEntityId: Id }) {
  const teacher = t.people.addRelationship({ name: 'Matrix Instructor', start, legalEntityId: subject.legalEntityId });
  const instructor = await saveInstructor(t.ctx, { personId: teacher.personId, name: 'Matrix Instructor', qualification: 'Instructor' });
  const draft = await saveItem(t.ctx, { code: 'matrix', definition: { title: 'Training Matrix', activities: [{ key: 'classroom', kind: 'session_attendance', required: true }] } });
  const item = await publishItemVersion(t.ctx, { itemId: draft.id });
  const session = await scheduleSession(t.ctx, { legalEntityId: subject.legalEntityId, itemVersionId: item.id, instructorIds: [instructor.id], seats: 1, dates: [{
    place: 'Training room', zone: TimeZone.parse('UTC'), from: Instant.parse('2026-11-10T11:00:00Z'), to: Instant.parse('2026-11-10T12:00:00Z'),
  }] });
  const open = await changeSession(t.ctx, { ...session.plan, sessionId: session.id, state: 'open' });
  await recordAttendance(t.ctx, { sessionId: session.id, sessionDateId: open.plan.dates[0]!.id, rows: [{ relationshipId: subject.relationshipId, mark: { state: 'present' } }] });
  const closed = await changeSession(t.ctx, { ...open.plan, sessionId: session.id, state: 'closed' });
  await changeSession(t.ctx, { ...closed.plan, sessionId: session.id, state: 'held' });
  const { recordIds } = await sealSession(t.ctx, { sessionId: session.id });
  return { sessionId: session.id, recordId: recordIds[0]! };
}

async function fresh(t: TestContext) {
  const [legalEntityId] = await testLegalEntities(t, 1);
  return arrangeSession(t, t.people.addRelationship({ name: 'Matrix Learner', start, legalEntityId: legalEntityId! }));
}

describeAccessCases({
  name: 'GET learning/records', route: recordsRoute,
  arrange: async t => ({ query: { recordId: (await fresh(t)).recordId } }),
  anotherOrganization: ({ status, body }) => {
    expect(status).toBe(200);
    expect(body).toEqual([]);
  },
  population: { capability: view, expect: 'absent', arrange: async (t, subject) => {
    const { recordId } = await arrangeSession(t, subject);
    return { request: { query: { recordId } }, markers: [recordId] };
  } },
});

describeAccessCases({
  name: 'GET learning/roster', route: rosterRoute,
  arrange: async t => ({ query: { sessionId: (await fresh(t)).sessionId } }),
  anotherOrganization: ({ status, body }) => {
    expect(status).toBe(200);
    expect(body).toEqual([]);
  },
  population: { capability: view, expect: 'absent', arrange: async (t, subject) => {
    const { sessionId } = await arrangeSession(t, subject);
    return { request: { query: { sessionId } }, markers: [subject.relationshipId] };
  } },
});

describeAccessCases({
  name: 'GET learning/certificate', route: certificateRoute,
  arrange: async t => ({ query: { recordId: (await fresh(t)).recordId } }),
});
