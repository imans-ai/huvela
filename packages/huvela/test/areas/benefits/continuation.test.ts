import { expect, it } from 'vitest';
import { approveProviderFile, continuationOffers, continuationPaymentHistory, continuationWorklist, exportProviderFile, openContinuation, prepareProviderFile, publishPlanVersion, recordContinuationAnswer, requestEnrolment, savePlan } from '../../../server/areas/benefits';
import { createExternalParty, movementApplied } from '../../../server/areas/people';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { storeDocument } from '../../../server/kernel/documents';
import { defaults } from '../../../server/kernel/documents/defaults';
import { defineCommand } from '../../../server/kernel/http';
import { newId } from '../../../server/kernel/ids';
import { drainOutbox, publish } from '../../../server/kernel/outbox';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, recordTestAuditEvent, testSubjectKind } from '../../support';

registerDefaults('documents', defaults);

it.each(['not_applicable', 'offered', 'accepted'] as const)('opens one review from repeated termination events and processes %s', async (outcome) => {
  const clock = manualClock(Instant.parse('2026-11-14T15:00:00Z'));
  const t = await createTestContext({ permissions: 'all', clock });
  const { id: legalEntityId } = await createLegalEntity(t.ctx, { country: 'BR', currency: 'BRL', taxId: cnpjOf(fictionalCnpjRoot('benefits-test'), 1),
    timeZone: TimeZone.parse('America/Sao_Paulo'), legalName: 'Fictional Employer' });
  const from = LocalDate.parse('2025-01-01');
  const effectiveDate = LocalDate.parse('2026-11-14');
  const worker = t.people.addRelationship({ name: 'Fictional worker', legalEntityId: legalEntityId!, start: from });
  await grantFor(t, t, { capabilities: ['huvela.benefits.manage', 'huvela.benefits.view', 'huvela.documents.manage', 'huvela.documents.view'], dataClasses: ['employment', 'payroll_financial'] });
  const p = await savePlan(t.ctx, { name: 'Health', kind: 'health', delivery: 'provider', regulatoryProfile: 'health_continuation' });
  const { id: providerId } = await createExternalParty(t.ctx, { type: 'organization', name: 'Fictional Provider', country: 'BR', roles: ['provider'] });
  await publishPlanVersion(t.ctx, { planId: p.id, legalEntityId: legalEntityId!, providerId, from, source: 'policy', mode: 'hr_only', currency: 'BRL', counting: 'fixed_monthly',
    options: [{ code: 'standard', name: 'Standard', employer: '220', employee: '0' }] });
  const enrolment = await requestEnrolment(t.ctx, { relationshipId: worker.relationshipId, planId: p.id, channel: 'hr', option: 'standard', date: from });
  const movementId = newId();
  const signal = defineCommand('benefits.testTermination', async (ctx, _input: object) => {
    const payload = { subject: { kind: testSubjectKind, id: movementId }, data: { movementId, personId: worker.personId, relationshipId: worker.relationshipId,
      legalEntityId: legalEntityId!, effectiveDate, type: 'termination' as const, correctsMovementId: null, batchId: null, reasonClass: null, factGroups: [] } };
    await publish(ctx, movementApplied, payload);
    await publish(ctx, movementApplied, payload);
    await recordTestAuditEvent(ctx);
  });
  await signal(t.ctx, {});
  await drainOutbox(t.ctx);
  const offers = await continuationOffers(t.ctx, { relationshipId: worker.relationshipId });
  expect(offers).toEqual([expect.objectContaining({ movementId, state: 'needs_review' })]);
  const [offer] = offers;
  if (outcome === 'offered') {
    await expect(continuationWorklist(t.ctx, {})).resolves.toEqual([expect.objectContaining({ id: offer!.id, personName: 'Fictional worker' })]);
    await expect(continuationPaymentHistory(t.ctx, { offerId: offer!.id })).resolves.toEqual({ verifiedMonths: 0, unverifiedMonths: 0 });
    const outsider = await t.asUser({ id: 'outside-benefits', name: 'Outside Benefits' }, { permissions: 'all' });
    await expect(continuationWorklist(outsider.ctx, {})).resolves.toEqual([]);
    await expect(continuationPaymentHistory(outsider.ctx, { offerId: offer!.id })).rejects.toMatchObject({ code: 'no_access' });
  }
  if (outcome !== 'not_applicable') {
    await ensureDefaults(t.ctx);
    const letter = await storeDocument(t.ctx, { type: 'other', personId: worker.personId, relationshipId: worker.relationshipId, dataClass: 'employment',
      title: 'Continuation letter', file: { name: 'continuation.pdf', content: Buffer.from('%PDF-1.4\n% Fictional continuation offer.\n%%EOF\n').toString('base64') } });
    const proof = await storeDocument(t.ctx, { type: 'other', personId: worker.personId, relationshipId: worker.relationshipId, dataClass: 'payroll_financial',
      title: 'Pre-Huvela premiums', file: { name: 'premium.pdf', content: Buffer.from('%PDF-1.4\n% Fictional paid premium history.\n%%EOF\n').toString('base64') } });
    const externalPremiums = Array.from({ length: 12 }, (_, i) => ({ month: LocalDate.addMonths(from, i), documentId: proof.id }));
    const decision = { offerId: offer!.id, outcome: 'offered', reason: 'Contributions verified', letterId: letter.id, deliveredOn: effectiveDate,
      deliveryReference: 'DEMO-RECEIPT', review: { modality: 'dismissed_without_cause', contribution: 'premium', months: 12, externalPremiums } } as const;
    await expect(openContinuation(t.ctx, { ...decision, review: { ...decision.review, externalPremiums: externalPremiums.slice(1) } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated' });
    await expect(openContinuation(t.ctx, { ...decision, review: { ...decision.review, contribution: 'copayment_only' } }, { expectedVersion: offer!.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated' });
    const opened = await openContinuation(t.ctx, decision, { expectedVersion: offer!.version });
    expect(opened).toMatchObject({ coverageUntil: '2027-05-14', contributionMonths: 12, deliveryReference: 'DEMO-RECEIPT' });
    await expect(continuationPaymentHistory(t.ctx, { offerId: opened.id })).resolves.toEqual({ verifiedMonths: 0, unverifiedMonths: 0, externalVerifiedMonths: 12 });
    if (outcome === 'accepted') {
      const batch = { providerId, cutoff: effectiveDate, enrolmentIds: [enrolment.id], continuationOfferId: opened.id };
      await expect(prepareProviderFile(t.ctx, batch)).rejects.toMatchObject({ details: { rule: 'benefits.continuation_not_ready' } });
      const self = await t.asUser({ id: 'worker', name: 'Worker' }, { permissions: ['huvela.self.use', 'huvela.benefits.self', 'huvela.payroll_financial.read'] });
      await linkFor(t, self, worker.personId);
      await recordContinuationAnswer(self.ctx, { offerId: opened.id, answer: 'accepted' }, { expectedVersion: opened.version });
      const prepared = await prepareProviderFile(t.ctx, batch);
      await expect(prepareProviderFile(t.ctx, batch)).rejects.toMatchObject({ details: { rule: 'benefits.instruction_already_prepared' } });
      const reviewer = await t.asUser({ id: 'benefits-reviewer', name: 'Reviewer' }, { permissions: 'all' });
      await grantFor(t, reviewer, { capabilities: ['huvela.benefits.manage'], dataClasses: ['payroll_financial'] });
      const approved = await approveProviderFile(reviewer.ctx, { fileId: prepared.id }, { expectedVersion: prepared.version });
      const exported = await exportProviderFile(t.ctx, { fileId: approved.id }, { expectedVersion: approved.version });
      expect(exported.csv).toContain(`${enrolment.id},continuation,2026-11-15,standard,,,,,,2027-05-14`);
      return;
    }
    clock.set(Instant.parse('2026-12-14T23:00:00Z'));
    await runDue(t.ctx);
    expect(await continuationOffers(t.ctx, { relationshipId: worker.relationshipId })).toEqual([expect.objectContaining({ state: 'offered', optionUntil: '2026-12-14' })]);
    clock.set(Instant.parse('2026-12-15T16:00:00Z'));
    await runDue(t.ctx);
    expect(await continuationOffers(t.ctx, { relationshipId: worker.relationshipId })).toEqual([expect.objectContaining({ state: 'expired' })]);
    return;
  }
  await expectAuditEvent(t, { action: 'benefits.continuation.reviewed' }, () => openContinuation(t.ctx, {
    offerId: offer!.id, outcome, reason: 'No contributions in the verified history',
  }, { expectedVersion: offer!.version }));
  expect(await continuationOffers(t.ctx, { relationshipId: worker.relationshipId })).toEqual([expect.objectContaining({ state: 'not_applicable' })]);
});
