import { expect, it, vi } from 'vitest';
import { filing, filings, startObligationsCalendar } from '../../../server/areas/obligations';
import { importResults } from '../../../server/areas/occupational-health';
import { addIdentifier, confirmRelationship, createPerson, draftRelationship, peoplePortAdapter } from '../../../server/areas/people';
import { confirmAssignment, exposureFacts, hazardPayFacts, publishGroupRevision, saveEnvironment, saveGroupVersion, saveHazardPayCondition, saveProfessional, saveTechnicalDocument } from '../../../server/areas/safety';
import { fictionalCpf } from '../../../server/demo/domain/numbers';
import { storeDocument } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { newId } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, manualClock, TimeZone } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor } from '../../support';
import { placementFacts, testEstablishment } from '../people/placement';

registerDefaults('documents', documentDefaults);

const date = LocalDate.parse;

it('does not treat missing period facts as a negative technical conclusion', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const scope = { relationshipId: newId(), period: { from: date('2026-11-01'), to: date('2026-12-01') } };
  await expect(hazardPayFacts(t.ctx, scope)).resolves.toMatchObject({ state: 'incomplete', gaps: [{ code: 'hazard_pay_conclusion' }] });
  await expect(exposureFacts(t.ctx, scope)).resolves.toMatchObject({ state: 'incomplete', segments: [{ gaps: ['assignment'] }] });
  await expect(exposureFacts(t.ctx, { ...scope, period: { ...scope.period, to: scope.period.from } })).rejects.toMatchObject({ code: 'invalid_input' });
});

it('pins period facts to group versions and opens both filing requirements with access-projected notices', async () => {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(Instant.parse('2026-11-25T12:00:00Z')) });
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
  const worker = await t.asMachine({ id: 'job:outbox', label: 'Outbox worker' });
  await ensureDefaults(t.ctx);
  const { id: legalEntityId } = await createLegalEntity(t.ctx, { country: 'BR', taxId: '12345678000195', legalName: 'Fictional Company', currency: 'BRL', timeZone: TimeZone.parse('America/Manaus') });
  const establishmentId = await testEstablishment(t, legalEntityId);
  const from = date('2026-11-01');
  const middle = date('2026-11-15');
  const period = { from, to: date('2026-12-01') };
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage', 'huvela.safety.view', 'huvela.safety.exposure_manage', 'huvela.safety.documents_manage', 'huvela.safety.hazard_pay_view', 'huvela.documents.view', 'huvela.documents.manage', 'huvela.occupational_health.exams_manage', 'huvela.obligations.view', 'huvela.obligations.configure'], dataClasses: ['directory', 'personal_identity', 'employment', 'health_occupational'] });
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Fictional Worker', givenNames: 'Fictional', familyNames: 'Worker', birthDate: date('1990-05-02') } });
  await addIdentifier(t.ctx, { personId: person.id, scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf('safety-filing-test') });
  const draft = await draftRelationship(t.ctx, { personId: person.id, legalEntityId, kind: 'employee', start: from, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, legalEntityId) });
  const relationshipId = draft.relationship.id;
  await confirmRelationship(t.ctx, { relationshipId });
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  await startObligationsCalendar(t.ctx, { from });
  const environment = await saveEnvironment(t.ctx, { establishmentId, name: 'Fictional plant', description: 'Production', from });
  const professional = await saveProfessional(t.ctx, { name: 'Fictional Professional', council: 'DEMO', jurisdiction: 'SP', number: 'DEMO-001', from });
  const file = { name: 'demo.html', bytes: new TextEncoder().encode('<p>Fictional signed evidence</p>'), generated: 'text/html' as const };
  const document = await storeDocument(t.ctx, { legalEntityId: legalEntityId!, type: 'other', dataClass: 'employment', file });
  const sourceInput = { legalEntityId: legalEntityId!, establishmentIds: [establishmentId], professionalId: professional.id, documentId: document.id,
    documentVersionId: document.current!.id, issuedOn: from, effectiveFrom: from, signatureForm: 'demo', audience: 'staff' as const };
  const source = await saveTechnicalDocument(t.ctx, { ...sourceInput, type: 'social_security_exposure_report' });
  const payReport = await saveTechnicalDocument(t.ctx, { ...sourceInput, type: 'hazard_pay_report' });
  const input = { establishmentId, code: 'production', name: 'Production', activities: 'Operate fictional machinery', environmentIds: [environment.id], technicalDocumentId: source.id };
  const old = await expectAuditEvent(t, { action: 'safety.group_version.saved' }, () => saveGroupVersion(t.ctx, { ...input,
    hazards: [{ category: 'physical', code: '02.01.001', tableVersion: 'demo', evaluation: 'quantitative', intensity: '88', unit: 'dB(A)', technique: 'Dosimetry' }],
    socialSecurity: { years: 25, agentCodes: ['02.01.001'] },
  }));
  await publishGroupRevision(t.ctx, { ...old, date: from });
  const { exposureReviews, confirmReview } = await import('../../../server/areas/safety');
  const [review] = await exposureReviews(t.ctx, { relationshipId });
  if (review) await confirmReview(t.ctx, { reviewId: review.id, decisions: [{ groupId: old.groupId, action: 'confirm' }] });
  else await confirmAssignment(t.ctx, { relationshipId, groupId: old.groupId, date: from });
  await saveHazardPayCondition(t.ctx, { groupVersionId: old.groupVersionId, hazardCode: '02.01.001', kind: 'unhealthy', grade: 'medium', state: 'concluded', technicalDocumentId: payReport.id, from });
  const next = await saveGroupVersion(t.ctx, { ...input, groupId: old.groupId, hazards: [{ category: null, code: '09.01.001' }] });
  await publishGroupRevision(t.ctx, { ...next, date: middle });
  await expect(exposureFacts(t.ctx, { relationshipId, period })).resolves.toMatchObject({ state: 'incomplete', segments: [
    { from, to: middle, classification: '25_years', rows: [{ groupVersionId: old.groupVersionId }] },
    { from: middle, to: period.to, classification: null, gaps: ['technical_conclusion'], rows: [{ groupVersionId: next.groupVersionId }] },
  ] });
  await expect(hazardPayFacts(t.ctx, { relationshipId, period })).resolves.toMatchObject({ state: 'incomplete', segments: [
    { from, to: middle, state: 'concluded', grade: 'medium' }, { from: middle, to: period.to, state: 'unknown' },
  ] });
  await importResults(t.ctx, { results: [{ relationshipId, purpose: 'periodic', performedOn: middle, determinedOn: middle,
    procedures: [], official: 'apto', scope: { functionCode: 'demo' }, providerReference: 'demo-exam',
    physician: { name: 'Fictional Physician', council: 'CRM', registration: 'DEMO-001', jurisdiction: 'SP' }, certificate: { file, clinical: false },
  }] });
  expect(await drainOutbox(worker.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  const rows = await filings(t.ctx, { legalEntityIds: [legalEntityId] });
  const health = rows.find(({ eventType }) => eventType === 'S-2220');
  const exposure = rows.filter(({ eventType }) => eventType === 'S-2240');
  expect(exposure).toHaveLength(2);
  expect(health?.dueOn).toBe('2026-12-15');
  expect(exposure.map(({ dueOn }) => dueOn)).toEqual(['2026-12-15', '2026-12-15']);
  const id = health!.filing!.id;
  const [revision] = (await filing(t.ctx, { id })).revisions;
  expect(revision?.fields).toContainEqual(expect.objectContaining({ field: 'aso.resAso', value: 'apto', dataClass: 'health_occupational' }));
  const reader = await t.asUser({ id: 'work-exposure-reader' }, { permissions: 'all' });
  await grantFor(t, reader, { capabilities: ['huvela.obligations.view'], dataClasses: ['employment'] });
  expect((await filing(reader.ctx, { id })).revisions[0]?.fields).toEqual([]);
});
