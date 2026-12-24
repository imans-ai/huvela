import { expect, it } from 'vitest';
import { contributionAdjustment, contributionFacts, contributionSnapshots, freezeContributions, offerFor, publishPlanVersion, requestEnrolment, savePlan, saveTransportDeclaration, submitMyTransportDeclaration, transportDeclarationReference, transportDeclarations, waive } from '../../../server/areas/benefits';
import { planAdhesionReference, revokeAuthorisation } from '../../../server/areas/pay';
import { confirmRelationship, createPerson, draftRelationship } from '../../../server/areas/people';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import { newId } from '../../../server/kernel/ids';
import { acceptDocument, myAcceptances, requestAcceptance, storeDocument } from '../../../server/kernel/documents';
import { defaults } from '../../../server/kernel/documents/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';
import { placementFacts } from '../people/placement';

registerDefaults('documents', defaults);

it('requires the worker’s signature for the exact dated transport waiver and refuses reuse', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.documents.manage', 'huvela.documents.view'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const from = LocalDate.parse('2026-11-14');
  const worker = t.people.addRelationship({ name: 'Fictional worker', legalEntityId: legalEntityId!, start: from });
  const self = await t.asUser({ id: 'worker', name: 'Worker' }, { permissions: ['huvela.self.use', 'huvela.benefits.self', 'huvela.payroll_financial.read'] });
  await linkFor(t, self, worker.personId);
  const terms = { relationshipId: worker.relationshipId, from, state: 'waives' as const, lines: [], presentialDays: [] };
  const document = await storeDocument(t.ctx, { type: 'other', relationshipId: worker.relationshipId, dataClass: 'employment', title: 'Transport declaration',
    file: { name: 'transport.pdf', content: Buffer.from('%PDF-1.4\n% I decline the offered transport benefit.\n%%EOF\n').toString('base64') } });
  const request = await requestAcceptance(t.ctx, { documentId: document.id, personId: worker.personId,
    level: 'simple_signature', agreedValue: transportDeclarationReference(terms) });
  const signed = await acceptDocument(self.ctx, { requestId: request.id, contentHash: request.contentHash, confirmed: true }, { expectedVersion: request.version });
  const acceptanceId = signed.acceptance!.id;
  await expect(saveTransportDeclaration(self.ctx, { ...terms, acceptanceId, from: LocalDate.addDays(from, 1) }))
    .rejects.toMatchObject({ code: 'domain_rule_violated' });
  await expectAuditEvent(self, { action: 'benefits.transport_declaration.saved' }, () => waive(self.ctx, { relationshipId: worker.relationshipId, from, acceptanceId }));
  expect(await transportDeclarations(self.ctx, { relationshipId: worker.relationshipId, self: true })).toEqual([expect.objectContaining({ from, state: 'waives' })]);
  await expect(waive(self.ctx, { relationshipId: worker.relationshipId, from, acceptanceId })).rejects.toMatchObject({ code: 'version_conflict' });
  const renewal = { ...terms, from: LocalDate.addDays(from, 1) };
  await expect(submitMyTransportDeclaration(t.ctx, renewal)).rejects.toMatchObject({ code: 'no_access' });
  const pending = await submitMyTransportDeclaration(self.ctx, renewal);
  expect(pending.state).toBe('pending_signature');
  expect(await transportDeclarations(self.ctx, { relationshipId: worker.relationshipId, self: true })).toHaveLength(1);
  const ceremony = (await myAcceptances(self.ctx, {})).pending.find(item => item.id === pending.id)!;
  await acceptDocument(self.ctx, { requestId: ceremony.id, contentHash: ceremony.contentHash, confirmed: true }, { expectedVersion: ceremony.version });
  await expect(submitMyTransportDeclaration(self.ctx, renewal)).resolves.toMatchObject({ state: 'saved' });
  expect(await transportDeclarations(self.ctx, { relationshipId: worker.relationshipId, self: true })).toHaveLength(2);
});

it('binds the worker’s adhesion to one plan version and omits the contribution after revocation', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.documents.manage', 'huvela.documents.view', 'huvela.pay.manage', 'huvela.people.manage', 'huvela.people.view'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const from = LocalDate.parse('2026-11-01');
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Fictional Worker', givenNames: 'Fictional', familyNames: 'Worker', birthDate: LocalDate.parse('1990-01-01') } });
  const drafted = await draftRelationship(t.ctx, { personId: person.id, legalEntityId: legalEntityId!, kind: 'employee', start: from,
    contractTerms: {}, facts: await placementFacts(t, legalEntityId!) });
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  t.people.addPerson({ name: 'Fictional worker', personId: person.id });
  const worker = t.people.addRelationship({ name: 'Fictional worker', legalEntityId: legalEntityId!, start: from, personId: person.id, relationshipId: drafted.relationship.id });
  const self = await t.asUser({ id: 'worker', name: 'Worker' }, { permissions: ['huvela.self.use', 'huvela.benefits.self', 'huvela.payroll_financial.read'] });
  await linkFor(t, self, worker.personId);
  const plan = await savePlan(t.ctx, { name: 'Health', kind: 'health', delivery: 'provider' });
  const version = await publishPlanVersion(t.ctx, { planId: plan.id, legalEntityId: legalEntityId!, from, source: 'policy', mode: 'self_service',
    currency: 'EUR', counting: 'fixed_monthly', options: [{ code: 'standard', name: 'Standard', employer: '22', employee: '5' }] });
  const [offer] = await offerFor(self.ctx, { relationshipId: worker.relationshipId, date: from, self: true });
  const agreement = { relationshipId: worker.relationshipId, validFrom: from, planVersionId: version.id, option: 'standard', amount: '5', currency: 'EUR' };
  const document = await storeDocument(t.ctx, { type: 'other', relationshipId: worker.relationshipId, dataClass: 'employment', title: 'Plan adhesion',
    file: { name: 'adhesion.pdf', content: Buffer.from('%PDF-1.4\n% Fictional plan adhesion.\n%%EOF\n').toString('base64') } });
  const request = await requestAcceptance(t.ctx, { documentId: document.id, personId: worker.personId,
    level: 'simple_signature', agreedValue: planAdhesionReference(agreement) });
  const signed = await acceptDocument(self.ctx, { requestId: request.id, contentHash: request.contentHash, confirmed: true }, { expectedVersion: request.version });
  const selection = { relationshipId: worker.relationshipId, planId: plan.id, option: 'standard', date: from, channel: 'self', quoteToken: offer!.quoteToken } as const;
  await expect(requestEnrolment(self.ctx, selection)).rejects.toMatchObject({ code: 'domain_rule_violated' });
  const row = await requestEnrolment(self.ctx, { ...selection, acceptanceId: signed.acceptance!.id });
  const facts = defineQuery('test.benefitsContribution', async (ctx, _input: object) => contributionFacts(ctx, {
    legalEntityId: legalEntityId!, relationshipIds: [worker.relationshipId], period: { from, to: LocalDate.endOfMonth(from) },
  }));
  await expect(facts(t.ctx, {})).resolves.toEqual([expect.objectContaining({ amount: '5', planId: plan.id, authorisationId: row.authorisationId })]);
  await grantFor(t, t, { capabilities: ['huvela.benefits.view'], dataClasses: ['payroll_financial'] });
  const freeze = defineCommand('test.freezeBenefits', async (ctx, _input: object) => freezeContributions(ctx,
    { runId: newId(), legalEntityId: legalEntityId!, periodFrom: from, periodTo: LocalDate.endOfMonth(from) }, newId(),
    [{ factType: 'benefits.employee_contribution', relationshipId: worker.relationshipId, personId: worker.personId,
      sourceRef: row.id, amount: '5', currency: 'EUR', detail: { authorisationId: row.authorisationId } }]));
  await expectAuditEvent(t, { action: 'benefits.contribution.frozen' }, () => freeze(t.ctx, {}));
  const [snapshot] = await contributionSnapshots(t.ctx, { enrolmentId: row.id });
  expect(snapshot).toMatchObject({ amount: '5', evidence: { authorisationId: row.authorisationId } });
  await expect(contributionAdjustment(t.ctx, { snapshotId: snapshot!.id })).resolves.toMatchObject({ state: 'unchanged', nextPeriodFrom: '2026-12-01' });
  await revokeAuthorisation(t.ctx, { authorisationId: row.authorisationId!, from: LocalDate.addDays(from, 15), reason: 'Fictional withdrawal' }, { expectedVersion: 1 });
  await expect(facts(t.ctx, {})).resolves.toEqual([]);
  await expect(contributionAdjustment(t.ctx, { snapshotId: snapshot!.id })).resolves.toMatchObject({ state: 'needs_review', nextPeriodFrom: '2026-12-01' });
  await expect(contributionSnapshots(t.ctx, { enrolmentId: row.id })).resolves.toEqual([expect.objectContaining({ amount: '5' })]);
});
