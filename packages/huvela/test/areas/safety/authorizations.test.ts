import { expect, it } from 'vitest';
import staffRoute from '../../../server/api/huvela/ui/safety/authorizations.get';
import teamRoute from '../../../server/api/huvela/ui/safety/team-authorizations.get';
import { openExam, recordDetermination, recordPerformed } from '../../../server/areas/occupational-health';
import { confirmRelationship, createPerson, draftRelationship } from '../../../server/areas/people';
import { attestTraining, clearance, draftAuthorization, holdAuthorization, issueAuthorization, revokeAuthorization, saveCriticalActivity } from '../../../server/areas/safety';
import { registerMedicalClearance } from '../../../server/areas/safety/ports';
import { acceptDocument, acceptanceToShow } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities, type TestContext } from '../../support';
import { placementFacts, testEstablishment } from '../people/placement';

registerDefaults('documents', documentDefaults);

async function arrange(t: TestContext, legalEntityId: Id) {
  const date = LocalDate.parse('2026-01-01');
  const until = LocalDate.parse('2028-01-01');
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Fictional Worker', givenNames: 'Fictional', familyNames: 'Worker', birthDate: LocalDate.parse('1990-01-01') } });
  const { relationship } = await draftRelationship(t.ctx, { personId: person.id, legalEntityId, kind: 'employee', start: date,
    contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, legalEntityId),
  });
  await confirmRelationship(t.ctx, { relationshipId: relationship.id });
  t.people.addPerson({ personId: person.id, name: 'Fictional Worker' });
  t.people.addRelationship({ relationshipId: relationship.id, personId: person.id, legalEntityId, start: date });
  await saveCriticalActivity(t.ctx, { code: 'forklift', name: 'Forklift operation', from: date, training: ['forklift'], equipment: [], medical: true });
  const scope = { kind: 'establishment' as const, ref: await testEstablishment(t, legalEntityId) };
  const key = { relationshipId: relationship.id, activity: 'forklift', scope };
  const draft = await draftAuthorization(t.ctx, { ...key, from: date, until });
  return { key, draft, date, until, person };
}

it('waits for medical evidence and acceptance, then respects a dated hold and revocation', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.people.manage', 'huvela.safety.authorizations_manage', 'huvela.occupational_health.view', 'huvela.occupational_health.exams_manage'] });
  const { key, draft, date, until, person } = await arrange(t, (await testLegalEntities(t, 1))[0]!);
  await attestTraining(t.ctx, { id: draft.id, certificationCode: 'forklift', from: date, until, reference: 'External fictional certificate' });
  const exam = await openExam(t.ctx, { relationshipId: key.relationshipId, purpose: 'periodic', anchor: 'forklift-exam', dueOn: date });
  await recordPerformed(t.ctx, { examId: exam.id, performedOn: date, procedures: [] });
  expect(await clearance(t.ctx, { ...key, date })).toBe('pending');
  let medical: 'pending' | 'cleared' = 'pending';
  const restore = registerMedicalClearance(async () => medical);
  try {
    expect(await clearance(t.ctx, { ...key, date })).toBe('pending');
    await expect(issueAuthorization(t.ctx, { id: draft.id })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'prerequisites_pending' } });
    medical = 'cleared';
    await expect(issueAuthorization(t.ctx, { id: draft.id }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    const issued = await expectAuditEvent(t, { action: 'safety.authorization.issued' }, () => issueAuthorization(t.ctx, { id: draft.id }));
    expect(await clearance(t.ctx, { ...key, date: LocalDate.parse('2026-11-14') })).toBe('pending');
    const worker = await t.asUser({ id: 'forklift-worker' }, { permissions: ['huvela.self.use'] });
    const other = await t.asUser({ id: 'other-worker' }, { permissions: ['huvela.self.use', 'huvela.team.use'] });
    await linkFor(t, worker, person.id);
    const shown = await acceptanceToShow(worker.ctx, { requestId: issued.requestId });
    await acceptDocument(worker.ctx, { requestId: issued.requestId, confirmed: true, contentHash: shown.contentHash });
    const today = LocalDate.parse('2026-11-14');
    expect(await clearance(t.ctx, { ...key, date: today })).toBe('cleared');
    expect(await clearance(worker.ctx, { ...key, date: today })).toBe('cleared');
    expect(await clearance(other.ctx, { ...key, date: today })).toBe('unknown');
    const later = LocalDate.addDays(today, 1);
    await holdAuthorization(t.ctx, { id: draft.id, from: later, reason: 'Fictional equipment check' });
    expect(await clearance(t.ctx, { ...key, date: today })).toBe('cleared');
    expect(await clearance(t.ctx, { ...key, date: later })).toBe('not_cleared');
    await expectAuditEvent(t, { action: 'safety.authorization.revoked' }, () => revokeAuthorization(t.ctx, { id: draft.id, on: later }));
    expect(await clearance(t.ctx, { ...key, date: later })).toBe('not_cleared');
  }
  finally {
    restore();
  }
});

it('uses a real activity-scoped fitness determination without returning the evidence', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.people.manage', 'huvela.safety.authorizations_manage', 'huvela.occupational_health.view', 'huvela.occupational_health.exams_manage'] });
  const { key, draft, date, until } = await arrange(t, (await testLegalEntities(t, 1))[0]!);
  await attestTraining(t.ctx, { id: draft.id, certificationCode: key.activity, from: date, until, reference: 'External fictional certificate' });
  const exam = await openExam(t.ctx, { relationshipId: key.relationshipId, purpose: 'periodic', anchor: 'forklift-exam', dueOn: date });
  await recordPerformed(t.ctx, { examId: exam.id, performedOn: date, procedures: [] });
  await recordDetermination(t.ctx, { examId: exam.id, official: 'fit', determinedOn: date,
    scope: { functionCode: 'operator', activities: [key.activity], validUntil: until },
    physician: { name: 'Fictional physician', council: 'DEMO', registration: 'DEMO-0123', jurisdiction: 'DEMO' },
    certificate: { clinical: true, writeOnly: true, file: { name: 'demo.html', bytes: new TextEncoder().encode('<p>DEMO</p>'), generated: 'text/html' } },
  });
  await expect(issueAuthorization(t.ctx, { id: draft.id })).resolves.toMatchObject({ requestId: expect.any(String) });
  const response = await t.request(staffRoute);
  expect(response.body).toMatchObject({ records: [{ medical: 'cleared', value: 'pending' }] });
  expect(JSON.stringify(response.body)).not.toContain('DEMO-0123');
});

const staffCase = {
  capability: 'huvela.safety.authorizations_manage',
  async arrange(t: TestContext, subject: { legalEntityId: Id }) {
    const { key, draft } = await arrange(t, subject.legalEntityId);
    return { request: {}, markers: [key.relationshipId, draft.id] };
  },
};
describeAccessCases({
  name: 'safety authorization register', route: staffRoute,
  arrange: async t => (await staffCase.arrange(t, { legalEntityId: (await testLegalEntities(t, 1))[0]! })).request,
  anotherOrganization: response => expect(response.body).toMatchObject({ records: [], activities: [] }),
  population: { ...staffCase, expect: 'absent' },
  dataClasses: { ...staffCase, classes: ['employment'], fields: ['relationshipId', 'attestations', 'medical'] },
});

describeAccessCases({
  name: 'team authorization projection', route: teamRoute,
  arrange: async t => (await staffCase.arrange(t, { legalEntityId: (await testLegalEntities(t, 1))[0]! })).request,
  anotherOrganization: response => expect(response.body).toEqual([]),
});
