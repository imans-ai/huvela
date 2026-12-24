import { expect, it, vi } from 'vitest';
import needsRoute from '../../../server/api/huvela/ui/occupational-health/needs.get';
import worklistRoute from '../../../server/api/huvela/ui/occupational-health/exams.get';
import selfRoute from '../../../server/api/huvela/ui/occupational-health/me.get';
import { clearanceFacts, openJourney, publishTemplate, saveTemplateDraft } from '../../../server/areas/journeys';
import { correctDetermination, custodyFor, examNeeds, examReferral, examResultsSheet, fitness, importResults, issueReferral, myExamCertificate, myHealth, openExam, recordCustody, recordDetermination, recordPerformed } from '../../../server/areas/occupational-health';
import { addIdentifier, confirmRelationship, createExternalParty, createPerson, draftRelationship, peoplePortAdapter } from '../../../server/areas/people';
import { fictionalCpf } from '../../../server/demo/domain/numbers';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { documentFacts, getDocument, storeDocumentFor } from '../../../server/kernel/documents';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import type { SheetContext, StagedRow } from '../../../server/kernel/import';
import type { PeoplePort } from '../../../server/kernel/people-port';
import type { Id } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities, type TestContext } from '../../support';
import { placementFacts } from '../people/placement';

registerDefaults('documents', documentDefaults);
const checkClearance = defineQuery('occupational-health.testClearance', clearanceFacts);
const testDocs = defineQuery('occupational-health.testDocuments', documentFacts);
const evidence = defineCommand('occupational-health.testEvidence', storeDocumentFor);
const planResults = defineQuery('occupational-health.testResultsSheet', (ctx, input: { rows: StagedRow[] }) => examResultsSheet.plan(ctx, input.rows, {} as SheetContext));
const date = LocalDate.parse('2026-10-01');

async function hire(t: TestContext, legalEntityId: Id) {
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Fictional Worker', givenNames: 'Fictional', familyNames: 'Worker', birthDate: LocalDate.parse('1990-05-02') } });
  const draft = await draftRelationship(t.ctx, { personId: person.id, legalEntityId, kind: 'employee', start: date, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, legalEntityId) });
  return { relationshipId: draft.relationship.id, personId: person.id };
}

async function arrange(t: TestContext, legalEntityId: Id) {
  const { relationshipId } = await hire(t, legalEntityId);
  await openExam(t.ctx, { relationshipId, purpose: 'periodic', anchor: 'opening', dueOn: date });
  return { request: { query: { relationshipId, date } }, markers: [relationshipId] };
}

const scoped = { capability: 'huvela.occupational_health.view', arrange: (t: TestContext, subject: { legalEntityId: Id }) => arrange(t, subject.legalEntityId) };
describeAccessCases({
  name: 'occupational exam needs', route: needsRoute,
  arrange: async t => (await arrange(t, (await testLegalEntities(t, 1))[0]!)).request,
  anotherOrganization: response => expect(response.body).toEqual([]),
  population: { ...scoped, expect: 'absent' },
  dataClasses: { ...scoped, classes: ['health_occupational'], fields: ['purpose', 'state', 'dueOn'] },
});
describeAccessCases({
  name: 'my occupational exams', route: selfRoute,
  arrange: async () => ({}),
  anotherOrganization: response => expect(response.body).toEqual([]),
});
describeAccessCases({
  name: 'occupational exam worklist', route: worklistRoute,
  arrange: async (t) => {
    await arrange(t, (await testLegalEntities(t, 1))[0]!);
    return { query: { view: 'exams' } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ items: [], total: 0 }),
});

it('derives the admission need, blocks clearance, and corrects fitness without exposing the certificate', async () => {
  const t = await createTestContext({ permissions: 'all' });
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage', 'huvela.safety.view', 'huvela.documents.view', 'huvela.journeys.configure', 'huvela.journeys.manage', 'huvela.journeys.view', 'huvela.occupational_health.view', 'huvela.occupational_health.exams_manage'], dataClasses: ['directory', 'personal_identity', 'employment', 'health_occupational'] });
  await ensureDefaults(t.ctx);
  const entity = await createLegalEntity(t.ctx, { country: 'BR', taxId: '12345678000195', legalName: 'Fictional Company', currency: 'BRL', timeZone: TimeZone.parse('America/Manaus') });
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Fictional Worker', givenNames: 'Fictional', familyNames: 'Worker', birthDate: LocalDate.parse('1990-05-02') } });
  await addIdentifier(t.ctx, { personId: person.id, scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf('occupational-health-test') });
  const draft = await draftRelationship(t.ctx, { personId: person.id, legalEntityId: entity.id, kind: 'employee', start: date, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, entity.id) });
  const relationshipId = draft.relationship.id;
  await confirmRelationship(t.ctx, { relationshipId });
  expect(await examNeeds(t.ctx, { scope: { relationshipIds: [relationshipId] }, asOf: date })).toContainEqual(expect.objectContaining({ purpose: 'admission', dueOn: date, state: 'required' }));
  expect(await checkClearance(t.ctx, { relationshipId, date })).toMatchObject({ state: 'not_cleared', reasons: [expect.objectContaining({ code: 'exam_pending' })] });
  expect(await fitness(t.ctx, { relationshipId, date })).toEqual({ value: 'pending' });
  for (const [kind, purpose, reference] of [['onboarding', 'admission', 'start_date'], ['offboarding', 'termination', 'last_day_worked']] as const) {
    const template = await saveTemplateDraft(t.ctx, {
      kind, name: `Fictional ${purpose} exam`, selection: [], definition: {
        phases: [{ key: 'exams', title: 'Exams' }],
        items: [{ key: 'exam', title: 'Exam', phase: 'exams', class: 'statutory', required: true, owner: { kind: 'role', role: 'subject' },
          due: { kind: 'reference', reference, offset: 0, unit: 'calendar', direction: 'after' }, dependsOn: [], conditions: [],
          completion: { kind: 'action', action: `occupational-health.${purpose}_exam`, params: {} } }],
      },
    });
    await publishTemplate(t.ctx, { templateId: template.id });
    await expectAuditEvent(t, { action: 'occupational-health.exam.opened' }, () => openJourney(t.ctx, { kind, relationshipId, trigger: { kind: 'manual', ref: `exam:${purpose}` }, referenceDates: { [reference]: date } }));
  }
  const exam = await openExam(t.ctx, { relationshipId, purpose: 'admission', anchor: 'opening', dueOn: date });
  expect((await openExam(t.ctx, { relationshipId, purpose: 'admission', anchor: 'duplicate', dueOn: date })).id).toBe(exam.id);
  const clinic = await createExternalParty(t.ctx, { type: 'organization', name: 'Clínica Fictícia', country: 'BR', roles: ['occupational_clinic'] });
  const referred = await expectAuditEvent(t, { action: 'occupational-health.exam.referred' }, () => issueReferral(t.ctx, { examId: exam.id, clinicId: clinic.id, workerName: 'Fictional Worker' }));
  expect(referred.referralId).toBeTruthy();
  expect(await examReferral(t.ctx, { examId: exam.id })).toMatchObject({ url: expect.any(String) });
  await expect(recordPerformed(t.ctx, { examId: exam.id, performedOn: date, procedures: [] }, { expectedVersion: 9 })).rejects.toMatchObject({ code: 'version_conflict' });
  await recordPerformed(t.ctx, { examId: exam.id, performedOn: date, procedures: [] }, { expectedVersion: referred.version });
  const input = {
    examId: exam.id, official: 'apto', determinedOn: date, scope: { functionCode: 'operator' },
    physician: { name: 'Fictional Physician', council: 'DEMO', registration: 'DEMO-1234', jurisdiction: 'DEMO' },
    certificate: { clinical: true, writeOnly: true, file: { name: 'demo.html', bytes: new TextEncoder().encode('<p>DEMO</p>'), generated: 'text/html' as const } },
  };
  const saved = await expectAuditEvent(t, {
    action: 'occupational-health.determination.recorded',
    changed: ['ohealth_determination.exam_id'],
  }, () => recordDetermination(t.ctx, input));
  const [certificate] = await testDocs(t.ctx, { personIds: [person.id], types: ['medical_certificate'] });
  expect(certificate).toBeDefined();
  await expect(getDocument(t.ctx, { id: certificate!.id })).rejects.toMatchObject({ code: 'not_found' });
  const worker = await t.asUser({ id: 'worker', name: 'Fictional Worker' }, { permissions: ['huvela.self.use', 'huvela.health_occupational.read', 'huvela.health_clinical.read'] });
  await linkFor(t, worker, person.id);
  await grantFor(t, t, { capabilities: ['huvela.occupational_health.configure'] });
  const custody = { legalEntityId: entity.id, custodian: { kind: 'physician' as const, name: 'Fictional Clinician' }, from: date, to: null, contact: 'custody@example.test', successor: null, handoverId: null };
  const savedCustody = await recordCustody(t.ctx, custody, { expectedVersion: 0 });
  await expect(recordCustody(t.ctx, { ...custody, from: LocalDate.addDays(date, 1) })).rejects.toMatchObject({ code: 'invalid_input' });
  expect(await custodyFor(worker.ctx, { relationshipId })).toMatchObject([{ id: savedCustody.id, custodian: 'Fictional Clinician' }]);
  expect(await myHealth(worker.ctx, {})).toMatchObject([{ relationshipId, exams: expect.arrayContaining([expect.objectContaining({ id: exam.id, certificate: true })]) }]);
  expect(await myExamCertificate(worker.ctx, { id: exam.id })).toMatchObject({ url: expect.any(String) });
  expect(await fitness(t.ctx, { relationshipId, date })).toMatchObject({ value: 'fit' });
  expect(await fitness(t.ctx, { relationshipId, date, scope: { functionCode: 'driver' } })).toEqual({ value: 'unknown' });
  expect(await checkClearance(t.ctx, { relationshipId, date })).toMatchObject({ state: 'cleared' });
  await correctDetermination(t.ctx, { ...input, official: 'inapto', correctsId: saved.id });
  expect(await fitness(t.ctx, { relationshipId, date })).toMatchObject({ value: 'unfit' });
  const doc = await evidence(t.ctx, { personId: person.id, relationshipId, legalEntityId: entity.id, type: 'medical_certificate', dataClass: 'health_occupational', file: input.certificate.file });
  const result = { relationshipId, purpose: 'periodic' as const, providerReference: 'FICTIONAL-42', performedOn: date, determinedOn: date, official: 'apto',
    scope: input.scope, physician: input.physician, procedures: [], certificate: { documentId: doc.id, versionId: doc.current!.id } };
  const values = { relationship: relationshipId, purpose: result.purpose, provider_reference: result.providerReference, performed_on: date, determined_on: date,
    official: result.official, function: 'operator', physician: input.physician.name, council: 'DEMO', registration: 'DEMO-1234', jurisdiction: 'DEMO',
    certificate_document: doc.id, certificate_version: doc.current!.id, procedures: '' };
  const sheet = { rows: [{ values, line: 2, fileName: 'fictional-results.csv' }] };
  expect(await planResults(t.ctx, sheet)).toMatchObject([{ action: 'create' }]);
  const [loaded] = await importResults(t.ctx, { results: [result] });
  expect(loaded).toMatchObject({ duplicate: false });
  expect(await planResults(t.ctx, sheet)).toMatchObject([{ action: 'unchanged', ref: { id: loaded!.examId } }]);
  expect(await importResults(t.ctx, { results: [result] })).toEqual([{ examId: loaded!.examId, duplicate: true }]);
});
