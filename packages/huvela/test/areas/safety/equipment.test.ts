import { expect, it } from 'vitest';
import { journey, openJourney, publishTemplate, saveTemplateDraft } from '../../../server/areas/journeys';
import { compliance, decideRecognition, recognise, saveCertification } from '../../../server/areas/learning';
import { confirmRelationship, createPerson, draftRelationship } from '../../../server/areas/people';
import { acknowledgeIssue, confirmAssignment, equipmentHoldingsSource, ppeCard, ppeToIssue, publishGroupRevision, publishInstruction, recordIssue, recordReturn, referCharge, requirementMatrix, requirements, saveEnvironment, saveGroupVersion, saveItem, saveProfessional, saveRule, saveSizeProfile, saveTechnicalDocument, trainingRequirementSource } from '../../../server/areas/safety';
import matrixRoute from '../../../server/api/huvela/ui/safety/requirement-matrix.get';
import pickRoute from '../../../server/api/huvela/ui/safety/ppe-pick-list.get';
import cardRoute from '../../../server/api/huvela/ui/safety/ppe-card.get';
import { acceptanceToShow, storeDocument } from '../../../server/kernel/documents';
import { defineQuery } from '../../../server/kernel/http';
import { defaults } from '../../../server/kernel/documents/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import type { Id } from '../../../server/kernel/ids';
import { createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities, type TestContext } from '../../support';
import { placementFacts, testEstablishment } from '../people/placement';

registerDefaults('documents', defaults);
const date = LocalDate.parse('2026-10-01');
const training = defineQuery('test.safetyTraining', (ctx, input: Parameters<typeof trainingRequirementSource.requirementsFor>[1]) => trainingRequirementSource.requirementsFor(ctx, input));
const holdings = defineQuery('test.safetyHoldings', (ctx, input: Parameters<typeof equipmentHoldingsSource.find>[1]) => equipmentHoldingsSource.find(ctx, input));

it('shares safety requirements with learning and reads back only the certification state', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [legalEntityId] = await testLegalEntities(t, 1);
  const worker = t.people.addRelationship({ name: 'Fictional Operator', legalEntityId: legalEntityId!, start: date });
  await grantFor(t, t, { capabilities: ['huvela.safety.view', 'huvela.safety.equipment_issue', 'huvela.learning.manage', 'huvela.learning.recognise', 'huvela.learning.compliance'], dataClasses: ['employment', 'development'] });
  const scope = { relationshipIds: [worker.relationshipId], date };
  const certificationCode = 'plant_operator';
  await saveRule(t.ctx, { code: 'plant-training', kind: 'training', target: certificationCode, from: date });
  const readSafety = () => requirements(t.ctx, { ...scope, kinds: ['training'] });
  expect(await readSafety()).toMatchObject([{ target: certificationCode, state: 'unknown' }]);
  await saveCertification(t.ctx, { code: certificationCode, title: 'Plant operator', effectiveFrom: date, validity: { kind: 'none' }, scope: 'employer' });
  expect(await compliance(t.ctx, scope)).toMatchObject([{ certificationCode, status: 'due', sources: [{ key: 'safety' }] }]);
  expect(await readSafety()).toMatchObject([{ target: certificationCode, state: 'required' }]);
  const proposal = await recognise(t.ctx, { relationshipId: worker.relationshipId, certificationCode, completedOn: date, reusedDates: [], note: 'Fictional practical training', minutes: 120 });
  await decideRecognition(t.ctx, { id: proposal.id, decision: 'accepted', effectiveOn: date }, { expectedVersion: proposal.version });
  expect(await readSafety()).toMatchObject([{ target: certificationCode, state: 'satisfied' }]);
});

for (const [kind, route, capability] of [['matrix', matrixRoute, 'huvela.safety.view'], ['pick', pickRoute, 'huvela.safety.equipment_issue'], ['card', cardRoute, 'huvela.safety.equipment_issue']] as const) {
  async function arrange(t: TestContext, legalEntityId: Id) {
    const establishmentId = await testEstablishment(t, legalEntityId);
    const worker = t.people.addRelationship({ name: 'Fictional PPE Worker', legalEntityId, establishmentId, start: date });
    await grantFor(t, t, { capabilities: ['huvela.safety.view', 'huvela.safety.equipment_issue'] });
    await ensureDefaults(t.ctx);
    await saveRule(t.ctx, { code: 'test-gloves', kind: 'equipment', target: 'Fictional PPE target', from: date });
    if (kind === 'card') {
      const item = await saveItem(t.ctx, { legalEntityId, type: 'Fictional PPE target', details: { manufacturer: 'Fictional', model: 'Test', durable: false, sizes: [], certificate: null } });
      await recordIssue(t.ctx, { relationshipId: worker.relationshipId, itemId: item.id, issuedOn: date, quantity: 1, reason: 'first', guidance: 'Test guidance', exceptionReason: 'Test certificate' });
    }
    return { request: { query: kind === 'matrix' ? { establishmentId, date } : kind === 'pick' ? { establishmentId, asOf: date } : { relationshipId: worker.relationshipId } }, markers: ['Fictional PPE target'] };
  }
  const scoped = { capability, arrange: (t: TestContext, subject: { legalEntityId: Id }) => arrange(t, subject.legalEntityId) };
  describeAccessCases({ name: `Safety PPE ${kind}`, route, arrange: async t => (await arrange(t, (await testLegalEntities(t, 1))[0]!)).request,
    anotherOrganization: (response) => { expect(JSON.stringify(response.body)).not.toContain('Fictional PPE target'); },
    population: { ...scoped, expect: 'absent' },
    dataClasses: { ...scoped, classes: ['employment'], fields: kind === 'matrix' ? ['target'] : ['type'] },
  });
}

it('shows gaps, keeps separate app and paper acknowledgements, and removes returned durable equipment from Holdings', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.safety.view', 'huvela.safety.equipment_issue', 'huvela.journeys.view', 'huvela.journeys.manage', 'huvela.journeys.configure'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const establishmentId = await testEstablishment(t, legalEntityId!);
  const worker = t.people.addRelationship({ name: 'Ana Fictícia', legalEntityId: legalEntityId!, establishmentId, start: date });
  const relationshipId = worker.relationshipId;
  await expectAuditEvent(t, { action: 'safety.requirement_rule.saved' }, () => saveRule(t.ctx, { code: 'site-harness', kind: 'equipment', target: 'harness', from: date, predicates: [{ kind: 'establishment', values: [establishmentId] }] }));
  await saveRule(t.ctx, { code: 'site-training', kind: 'training', target: 'site-induction', from: date });
  await saveSizeProfile(t.ctx, { relationshipId, date, sizes: { harness: 'M' } });
  expect(await ppeToIssue(t.ctx, { establishmentId, asOf: date })).toMatchObject([{ relationshipId, type: 'harness', size: 'M' }]);
  expect(await requirements(t.ctx, { relationshipIds: [relationshipId], date })).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'training', state: 'unknown' })]));
  expect(await training(t.ctx, { relationshipId, date })).toMatchObject([{ certificationCode: 'site-induction', due: date }]);
  expect(await requirementMatrix(t.ctx, { establishmentId, date })).toMatchObject([{ relationshipId, cells: { training: [{ state: 'unknown' }] } }]);

  const item = await saveItem(t.ctx, { legalEntityId: legalEntityId!, type: 'harness', details: { manufacturer: 'Fictional', model: 'Harness', sizes: ['M'], certificate: null, durable: true, serial: 'DEMO-1' } });
  const input = { relationshipId, itemId: item.id, quantity: 1, size: 'M', issuedOn: date, guidance: 'Inspecionar antes de usar.', reason: 'first' as const };
  await expect(recordIssue(t.ctx, { ...input, quantity: 0 })).rejects.toMatchObject({ code: 'invalid_input' });
  const first = await expectAuditEvent(t, { action: 'safety.ppe_issue.recorded' }, () => recordIssue(t.ctx, { ...input, exceptionReason: 'Fictional certificate pending verification' }));
  expect(await ppeCard(t.ctx, { relationshipId })).toMatchObject([{ id: first.id, acknowledgement: { state: 'pending' } }]);
  const workerUser = await t.asUser({ id: 'ppe-worker' }, { permissions: ['huvela.self.use'] });
  await linkFor(t, workerUser, worker.personId);
  const shown = await acceptanceToShow(workerUser.ctx, { requestId: first.requestId });
  expect(await acknowledgeIssue(workerUser.ctx, { issueId: first.id, ceremony: { means: 'in_app', contentHash: shown.contentHash, confirmed: true } })).toMatchObject({ state: 'accepted' });
  expect(await holdings(t.ctx, { relationshipId, date })).toMatchObject([{ ref: first.id, label: 'Fictional Harness' }]);

  const draft = await saveTemplateDraft(t.ctx, {
    kind: 'offboarding', name: 'Devolução na fábrica', selection: [], definition: {
      phases: [{ key: 'equipment', title: 'Equipamentos' }], items: [{
        key: 'return_ppe', phase: 'equipment', title: 'Devolver EPI', class: 'operational', required: true,
        owner: { kind: 'role', role: 'subject' }, due: null, dependsOn: [], conditions: [],
        completion: { kind: 'action', action: 'safety.collect_equipment', params: {} },
      }],
    },
  });
  const published = await publishTemplate(t.ctx, { templateId: draft.id }, { expectedVersion: draft.version });
  const ending = {
    kind: 'offboarding' as const, relationshipId, trigger: { kind: 'manual' as const, ref: 'factory-offboarding' },
    referenceDates: { last_day_worked: date }, templateVersionId: published.current!.id,
  };
  const { journeyId } = await openJourney(t.ctx, ending);
  expect(await openJourney(t.ctx, ending)).toMatchObject({ journeyId, created: false });
  const returnAction = async () => (await journey(t.ctx, { id: journeyId })).items.find(entry => entry.key === 'return_ppe');
  expect(await returnAction()).toMatchObject({ actionKey: 'safety.collect_equipment', actionStatus: 'open' });
  await recordReturn(t.ctx, { issueId: first.id, returnedOn: date, condition: 'Intacto' });
  expect(await returnAction()).toMatchObject({ actionStatus: 'done' });
  expect(await holdings(t.ctx, { relationshipId, date })).toEqual([]);
  const second = await recordIssue(t.ctx, { ...input, exceptionReason: 'Fictional certificate pending verification' });
  const scan = { name: 'signed-card.pdf', content: Buffer.from('%PDF-1.4\n% Fictional signed card\n%%EOF\n').toString('base64') };
  expect(await acknowledgeIssue(t.ctx, { issueId: second.id, ceremony: { means: 'on_behalf', file: scan, signedOn: date } })).toMatchObject({ state: 'accepted' });
  await expect(referCharge(t.ctx, { issueId: second.id, reason: 'damage', account: ' ' })).rejects.toMatchObject({ code: 'invalid_input' });
});

it('evaluates confirmed exposure and requests acknowledgement of the published instruction', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.people.manage', 'huvela.safety.view', 'huvela.safety.exposure_manage', 'huvela.safety.documents_manage', 'huvela.documents.manage', 'huvela.documents.view'] });
  const [entity] = await testLegalEntities(t, 1);
  const legalEntityId = entity!;
  const establishmentId = await testEstablishment(t, legalEntityId);
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Fictional Exposed Worker', givenNames: 'Fictional', familyNames: 'Worker', birthDate: LocalDate.parse('1990-01-01') } });
  const draft = await draftRelationship(t.ctx, { personId: person.id, legalEntityId, kind: 'employee', start: date, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, legalEntityId) });
  const relationshipId = draft.relationship.id;
  await confirmRelationship(t.ctx, { relationshipId });
  t.people.addPerson({ personId: person.id, name: 'Fictional Exposed Worker' });
  t.people.addRelationship({ relationshipId, personId: person.id, legalEntityId, establishmentId, start: date });
  const environment = await saveEnvironment(t.ctx, { establishmentId, name: 'Test production', description: 'Fictional environment', from: date });
  const professional = await saveProfessional(t.ctx, { name: 'Fictional Professional', council: 'DEMO', jurisdiction: 'DEMO', number: 'DEMO', from: date });
  const inventory = await storeDocument(t.ctx, { legalEntityId, type: 'other', dataClass: 'employment', file: { name: 'inventory.html', bytes: new TextEncoder().encode('<p>Fictional inventory</p>'), generated: 'text/html' } });
  const source = await saveTechnicalDocument(t.ctx, { legalEntityId, type: 'risk_inventory', establishmentIds: [establishmentId], professionalId: professional.id, documentId: inventory.id, documentVersionId: inventory.current!.id, issuedOn: date, effectiveFrom: date, signatureForm: 'demo', audience: 'staff' });
  const group = await saveGroupVersion(t.ctx, { establishmentId, code: 'test', name: 'Fictional Group', activities: 'production', hazards: [{ category: 'physical', code: 'noise', equipmentTypes: ['hearing_protection'] }], environmentIds: [environment.id], technicalDocumentId: source.id });
  await publishGroupRevision(t.ctx, { ...group, date }, { expectedVersion: group.version });
  await confirmAssignment(t.ctx, { groupId: group.groupId, relationshipId, date });
  await saveRule(t.ctx, { code: 'exposed-training', kind: 'training', target: 'sound-induction', hazards: ['noise'], from: date });
  const instruction = await expectAuditEvent(t, { action: 'safety.instruction.published' }, () => publishInstruction(t.ctx, { code: 'test-procedure', title: 'Fictional instruction', text: 'Read before entering.', groupVersionId: group.groupVersionId, from: date }));
  expect(instruction.requested).toBe(1);
  expect(await requirements(t.ctx, { relationshipIds: [relationshipId], date })).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'training', target: 'sound-induction', state: 'unknown' }),
    expect.objectContaining({ kind: 'equipment', target: 'hearing_protection', state: 'required' }),
    expect.objectContaining({ kind: 'instruction', target: 'test-procedure', state: 'pending' }),
  ]));
});
