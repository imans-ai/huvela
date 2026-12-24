import { expect, it } from 'vitest';
import { enrolments, entitlements, myBenefits, publishPlanVersion, requestChange, requestMyEnrolment, savePlan } from '../../../server/areas/benefits';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { defaults } from '../../../server/kernel/documents/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

registerDefaults('documents', defaults);

it('takes an employer-paid offer without a case and dates an end without changing earlier participation', async () => {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(Instant.parse('2025-01-01T12:00:00Z')) });
  await ensureDefaults(t.ctx);
  const [legalEntityId] = await testLegalEntities(t, 1);
  const from = LocalDate.parse('2025-01-01');
  const end = LocalDate.parse('2025-07-01');
  const worker = t.people.addRelationship({ name: 'Fictional worker', legalEntityId: legalEntityId!, start: from });
  const self = await t.asUser({ id: 'worker', name: 'Worker' }, { permissions: ['huvela.benefits.self', 'huvela.payroll_financial.read'] });
  await linkFor(t, self, worker.personId);
  await grantFor(t, t, { capabilities: ['huvela.benefits.manage', 'huvela.benefits.view'], dataClasses: ['employment', 'payroll_financial'] });
  const plan = await savePlan(t.ctx, { name: 'Meal card', kind: 'meal', delivery: 'card' });
  await publishPlanVersion(t.ctx, {
    planId: plan.id, legalEntityId: legalEntityId!, from, source: 'policy', mode: 'self_service', currency: 'EUR', counting: 'fixed_monthly',
    options: [{ code: 'standard', name: 'Standard', employer: '100', employee: '0' }, { code: 'premium', name: 'Premium', employer: '100', employee: '25' }],
  });
  const offer = (await myBenefits(self.ctx, {})).relationships[0]?.plans[0]?.enrolmentOffer;
  expect(offer?.options).toEqual([{ code: 'standard', name: 'Standard' }, { code: 'premium', name: 'Premium' }]);
  const input = { relationshipId: worker.relationshipId, planId: plan.id, option: 'standard', quoteToken: offer!.quoteToken };
  await expect(requestMyEnrolment(self.ctx, { ...input, option: 'premium' })).resolves.toMatchObject({ state: 'pending_signature' });
  expect(await enrolments(self.ctx, { relationshipId: worker.relationshipId, self: true, date: from })).toEqual([]);
  await expect(requestMyEnrolment(self.ctx, { ...input, quoteToken: 'stale' })).rejects.toMatchObject({ code: 'version_conflict' });
  const created = await expectAuditEvent(self, { action: 'benefits.enrolment.requested' }, () => requestMyEnrolment(self.ctx, input));
  expect(created).toMatchObject({ state: 'saved', requestState: 'approved', approvalCaseId: null });
  expect(await myBenefits(self.ctx, {})).toMatchObject({ relationships: [{ relationshipId: worker.relationshipId, plans: [{ name: 'Meal card', participation: 'active' }] }] });
  const period = { from, to: LocalDate.parse('2025-01-31') };
  expect(await entitlements(self.ctx, { relationshipId: worker.relationshipId, self: true, period })).toEqual([
    expect.objectContaining({ state: 'estimated', quantity: 1, employer: { amount: '100.00', currency: 'EUR' }, employee: { amount: '0.00', currency: 'EUR' } }),
  ]);
  await requestChange(t.ctx, { enrolmentId: created.id, kind: 'end', date: end, reason: 'Requested by worker' }, { expectedVersion: created.version });
  expect(await enrolments(self.ctx, { relationshipId: worker.relationshipId, self: true, date: from })).toEqual([expect.objectContaining({ participation: 'active' })]);
  expect(await enrolments(self.ctx, { relationshipId: worker.relationshipId, self: true, date: end })).toEqual([expect.objectContaining({ participation: 'ended' })]);
});
