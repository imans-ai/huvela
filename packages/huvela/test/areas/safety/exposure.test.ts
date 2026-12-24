import { expect, it } from 'vitest';
import personRoute from '../../../server/api/huvela/ui/safety/person.get';
import reviewsRoute from '../../../server/api/huvela/ui/safety/reviews.get';
import { exposureConflicts, resolveExposureConflict, saveRestriction } from '../../../server/areas/occupational-health';
import { confirmRelationship, createPerson, draftRelationship } from '../../../server/areas/people';
import { confirmReview, exposureOf, exposureReviews, previewGroupRevision, publishGroupRevision, saveEnvironment, saveGroupVersion, saveMappingRule, saveProfessional, saveTechnicalDocument, triggerFacts } from '../../../server/areas/safety';
import { storeDocument } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { drainOutbox } from '../../../server/kernel/outbox';
import { createTestContext, describeAccessCases, expectAuditEvent, grantFor, testLegalEntities, type TestContext } from '../../support';
import type { Id } from '../../../server/kernel/ids';
import { placementFacts, testEstablishment } from '../people/placement';

registerDefaults('documents', documentDefaults);

async function hireForMatrix(t: TestContext, legalEntityId: Id) {
  const date = LocalDate.parse('2026-10-01');
  const worker = await createPerson(t.ctx, { civilIdentity: { legalName: 'Fictional Worker', givenNames: 'Fictional', familyNames: 'Worker', birthDate: LocalDate.parse('1990-05-02') } });
  const draft = await draftRelationship(t.ctx, { personId: worker.id, legalEntityId, kind: 'employee', start: date, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, legalEntityId) });
  const relationshipId = draft.relationship.id;
  await confirmRelationship(t.ctx, { relationshipId });
  await drainOutbox(t.ctx);
  return { worker, relationshipId, date };
}

for (const [kind, route] of [['person', personRoute], ['reviews', reviewsRoute]] as const) {
  async function arrange(t: TestContext, legalEntityId: Id) {
    const { worker, date, relationshipId } = await hireForMatrix(t, legalEntityId);
    return { request: { query: kind === 'person' ? { personId: worker.id, date } : { relationshipId } }, markers: [relationshipId] };
  }
  const scoped = { capability: 'huvela.safety.view', arrange: (t: TestContext, subject: { legalEntityId: Id }) => arrange(t, subject.legalEntityId) };
  describeAccessCases({
    name: `GET /api/huvela/ui/safety/${kind}`, route,
    arrange: async t => (await arrange(t, (await testLegalEntities(t, 1))[0]!)).request,
    anotherOrganization: response => expect(response.body).toEqual([]),
    population: { ...scoped, expect: 'absent' },
    dataClasses: { ...scoped, classes: ['employment'], fields: ['relationshipId', 'state'] },
  });
}

it('opens one review from a real hire and does not infer absence of hazards', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.people.manage', 'huvela.safety.view', 'huvela.safety.exposure_manage'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Ana Lima', givenNames: 'Ana', familyNames: 'Lima', birthDate: LocalDate.parse('1990-05-02') } });
  const date = LocalDate.parse('2026-12-01');
  const draft = await draftRelationship(t.ctx, {
    personId: person.id, legalEntityId: legalEntityId!, kind: 'employee', start: date,
    contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, legalEntityId!),
  });
  const relationshipId = draft.relationship.id;
  expect(await exposureOf(t.ctx, { relationshipId, date })).toEqual({ state: 'unknown', assignments: [] });
  await confirmRelationship(t.ctx, { relationshipId }, { expectedVersion: draft.relationship.version });
  await drainOutbox(t.ctx);
  const reviews = await exposureReviews(t.ctx, { relationshipId });
  expect(reviews).toHaveLength(1);
  const review = reviews[0]!;
  expect(review).toMatchObject({ trigger: 'hire', state: 'open', effectiveOn: date, dueOn: date });
  expect(await exposureOf(t.ctx, { relationshipId, date })).toEqual({ state: 'under_review', assignments: [] });
  await expect(confirmReview(t.ctx, { reviewId: review.id, decisions: [] }, { expectedVersion: 5 })).rejects.toMatchObject({ code: 'version_conflict' });
  await expectAuditEvent(t, { action: 'safety.exposure_review.confirmed' }, () => confirmReview(t.ctx, { reviewId: review.id, decisions: [] }, { expectedVersion: 1 }));
  expect(await exposureOf(t.ctx, { relationshipId, date })).toEqual({ state: 'unknown', assignments: [] });
});

it('confirms a proposed assignment with evidence, then applies a new version without rewriting the earlier date', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.people.manage', 'huvela.safety.view', 'huvela.safety.exposure_manage', 'huvela.documents.view', 'huvela.documents.manage', 'huvela.occupational_health.adaptation_manage', 'huvela.occupational_health.determine'] });
  await ensureDefaults(t.ctx);
  const [legalEntityId] = await testLegalEntities(t, 1);
  const entity = legalEntityId!;
  const site = await testEstablishment(t, entity);
  const date = LocalDate.parse('2026-12-01');
  const later = LocalDate.parse('2027-01-01');
  const environment = await saveEnvironment(t.ctx, { establishmentId: site, name: 'Galpão', description: 'Área de produção', from: date });
  const professional = await saveProfessional(t.ctx, { name: 'Rita Fictícia', council: 'DEMO', jurisdiction: 'DEMO', number: 'DEMO-0001', from: date });
  const document = await storeDocument(t.ctx, { legalEntityId: entity, type: 'other', dataClass: 'employment', file: { name: 'demo.html', bytes: new TextEncoder().encode('<p>DEMO</p>'), generated: 'text/html' } });
  const source = await saveTechnicalDocument(t.ctx, { legalEntityId: entity, type: 'risk_inventory', establishmentIds: [site], professionalId: professional.id, documentId: document.id, documentVersionId: document.current!.id, issuedOn: date, effectiveFrom: date, signatureForm: 'demo', audience: 'staff' });
  const input = { establishmentId: site, code: 'production', name: 'Produção', activities: 'Operação de máquinas', environmentIds: [environment.id], technicalDocumentId: source.id };
  const old = await saveGroupVersion(t.ctx, { ...input, hazards: [{ category: 'physical', code: 'noise' }] });
  await publishGroupRevision(t.ctx, { ...old, date }, { expectedVersion: old.version });
  const mapping = await saveMappingRule(t.ctx, { groupId: old.groupId, criteria: { establishmentId: site } });
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Ana Lima', givenNames: 'Ana', familyNames: 'Lima', birthDate: LocalDate.parse('1990-05-02') } });
  const draft = await draftRelationship(t.ctx, { personId: person.id, legalEntityId: entity, kind: 'employee', start: date, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, entity) });
  const relationshipId = draft.relationship.id;
  await confirmRelationship(t.ctx, { relationshipId }, { expectedVersion: draft.relationship.version });
  await drainOutbox(t.ctx);
  const [review] = await exposureReviews(t.ctx, { relationshipId });
  expect(review).toMatchObject({ state: 'proposed', proposals: [{ groupVersionId: old.groupVersionId, ruleId: mapping.ruleId, ruleVersion: 1 }] });
  await confirmReview(t.ctx, { reviewId: review!.id, decisions: [{ groupId: old.groupId, action: 'confirm' }] }, { expectedVersion: 1 });
  const next = await saveGroupVersion(t.ctx, { ...input, groupId: old.groupId, hazards: [{ category: 'chemical', code: 'dust' }] }, { expectedVersion: 2 });
  expect(await previewGroupRevision(t.ctx, { ...next, date: later })).toMatchObject({ affected: [relationshipId], added: ['chemical:dust'], removed: ['physical:noise'] });
  await publishGroupRevision(t.ctx, { ...next, date: later }, { expectedVersion: next.version });
  expect(await exposureOf(t.ctx, { relationshipId, date })).toMatchObject({ state: 'known', assignments: [{ groupVersionId: old.groupVersionId, hazards: [{ code: 'noise' }] }] });
  expect(await exposureOf(t.ctx, { relationshipId, date: later })).toMatchObject({ state: 'known', assignments: [{ groupVersionId: next.groupVersionId, hazards: [{ code: 'dust' }] }] });
  expect(await triggerFacts(t.ctx, { relationshipId, window: { from: later, to: LocalDate.addDays(later, 1) } })).toEqual([{ effectiveDate: later, hazardSetChanged: true }]);
  const restriction = await saveRestriction(t.ctx, { relationshipId, from: later, type: 'other', value: 'Work away from airborne dust.', hazardCodes: ['dust'] });
  expect(await exposureConflicts(t.ctx, { relationshipId, date: later })).toMatchObject([{ code: 'restriction_exposure_conflict', restrictionId: restriction.id, groupId: old.groupId }]);
  await expectAuditEvent(t, { action: 'safety.exclusion.recorded' }, () => resolveExposureConflict(t.ctx, { relationshipId, date: later, restrictionId: restriction.id, groupId: old.groupId }));
  expect(await exposureConflicts(t.ctx, { relationshipId, date: later })).toEqual([]);
});
