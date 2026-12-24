import { expect } from 'vitest';
import complianceRoute from '../../../server/api/huvela/ui/learning/compliance.get';
import holdingsRoute from '../../../server/api/huvela/ui/learning/holdings.get';
import recognitionsRoute from '../../../server/api/huvela/ui/learning/recognitions.get';
import { recognise, saveCertification, saveRequirement } from '../../../server/areas/learning';
import { LocalDate } from '../../../server/kernel/time';
import { describeAccessCases, testLegalEntities } from '../../support';

const date = LocalDate.parse('2026-11-14');
const compliance = 'huvela.learning.compliance';
const recogniseCode = 'huvela.learning.recognise';

describeAccessCases({
  name: 'GET learning/compliance', route: complianceRoute,
  arrange: async () => ({ query: { date } }),
  anotherOrganization: ({ status, body }) => {
    expect(status).toBe(200);
    expect(body).toEqual({ rows: [] });
  },
  population: { capability: compliance, expect: 'absent', arrange: async (t, subject) => {
    await saveCertification(t.ctx, { code: 'matrix_training', title: 'Matrix Training', effectiveFrom: date, scope: 'employer', validity: { kind: 'none' } });
    await saveRequirement(t.ctx, { code: 'matrix_duty', certificationCode: 'matrix_training', effectiveFrom: date, applicability: [], due: { kind: 'before_start' } });
    return { request: { query: { date } }, markers: [subject.relationshipId] };
  } },
});

describeAccessCases({
  name: 'GET learning/holdings', route: holdingsRoute,
  arrange: async (t) => {
    const [id] = await testLegalEntities(t, 1);
    const worker = t.people.addRelationship({ name: 'Matrix worker', legalEntityId: id!, start: date });
    return { query: { personId: worker.personId, date } };
  },
  anotherOrganization: ({ status, body }) => {
    expect(status).toBe(200);
    expect(body).toEqual([]);
  },
});

describeAccessCases({
  name: 'GET learning/recognitions', route: recognitionsRoute,
  arrange: async () => ({ query: {} }),
  anotherOrganization: ({ status, body }) => {
    expect(status).toBe(200);
    expect(body).toEqual([]);
  },
  population: { capability: recogniseCode, expect: 'absent', arrange: async (t, subject) => {
    const row = await recognise(t.ctx, { relationshipId: subject.relationshipId, certificationCode: 'matrix_training', completedOn: date, proposedOn: date, minutes: 60, note: 'Training review' });
    return { request: { query: { personId: subject.personId } }, markers: [row.id] };
  } },
});
