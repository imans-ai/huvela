import { expect, it } from 'vitest';
import { approveProviderFile, exportProviderFile, prepareProviderFile, providerCoverage, providerWorklist, publishPlanVersion, recordProviderDispatch, recordProviderResponse, requestEnrolment, retryProviderInstruction, savePlan } from '../../../server/areas/benefits';
import { createExternalParty } from '../../../server/areas/people';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, grantFor, testLegalEntities } from '../../support';

it('approves a prepared batch independently and records each provider response once', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const date = LocalDate.parse('2026-11-14');
  const worker = t.people.addRelationship({ name: 'Fictional worker', legalEntityId: legalEntityId!, start: date });
  const approver = await t.asUser({ id: 'approver', name: 'Approver' }, { permissions: 'all' });
  const capabilities = ['huvela.benefits.manage', 'huvela.benefits.view'];
  await grantFor(t, t, { capabilities, dataClasses: ['employment', 'payroll_financial'] });
  await grantFor(t, approver, { capabilities, dataClasses: ['employment', 'payroll_financial'] });
  const plan = await savePlan(t.ctx, { name: 'Life insurance', kind: 'life_insurance', delivery: 'provider' });
  const { id: providerId } = await createExternalParty(t.ctx, { type: 'organization', name: 'Fictional Provider', country: 'PT', roles: ['provider'] });
  await publishPlanVersion(t.ctx, { planId: plan.id, legalEntityId: legalEntityId!, from: date, source: 'policy', mode: 'hr_only',
    currency: 'EUR', counting: 'fixed_monthly', providerId, options: [{ code: 'standard', name: 'Standard', employer: '15', employee: '0' }] });
  const enrolment = await requestEnrolment(t.ctx, { relationshipId: worker.relationshipId, planId: plan.id, option: 'standard', date, channel: 'hr' });
  const creditPeriod = { from: LocalDate.startOfMonth(date), to: LocalDate.endOfMonth(date) };
  const file = await prepareProviderFile(t.ctx, { providerId, cutoff: date, enrolmentIds: [enrolment.id], creditPeriod });
  await expect(approveProviderFile(t.ctx, { fileId: file.id }, { expectedVersion: file.version })).rejects.toMatchObject({ code: 'no_access' });
  await expect(providerWorklist(t.ctx, { providerId })).resolves.toEqual([expect.objectContaining({ fileId: file.id, fileState: 'prepared' })]);
  const approved = await approveProviderFile(approver.ctx, { fileId: file.id }, { expectedVersion: file.version });
  const [instruction] = await providerWorklist(t.ctx, { providerId });
  await expect(recordProviderResponse(t.ctx, { instructionId: instruction!.id, outcome: 'acknowledged', confirmedOn: date, reference: 'DEMO-ACK' }))
    .rejects.toMatchObject({ code: 'domain_rule_violated' });
  const exported = await exportProviderFile(t.ctx, { fileId: file.id }, { expectedVersion: approved.version });
  expect(exported.csv).toContain(`${instruction!.id},${enrolment.id},credit_order,${creditPeriod.from},standard,${creditPeriod.from},${creditPeriod.to},15.00,EUR`);
  await expect(recordProviderDispatch(t.ctx, { fileId: file.id, reference: 'DEMO-DISPATCH' }, { expectedVersion: exported.version }))
    .resolves.toMatchObject({ state: 'dispatched' });
  await expect(recordProviderResponse(t.ctx, { instructionId: instruction!.id, outcome: 'rejected', reference: 'DEMO-REJECTION' }))
    .resolves.toMatchObject({ fileState: 'closed' });
  await expect(recordProviderResponse(t.ctx, { instructionId: instruction!.id, outcome: 'acknowledged', confirmedOn: date, reference: 'DEMO-ACK' }))
    .rejects.toMatchObject({ code: 'domain_rule_violated' });
  const retry = await retryProviderInstruction(t.ctx, { instructionId: instruction!.id, cutoff: date });
  await expect(retryProviderInstruction(t.ctx, { instructionId: instruction!.id, cutoff: date })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  const retryApproved = await approveProviderFile(approver.ctx, { fileId: retry.id }, { expectedVersion: retry.version });
  const retryExport = await exportProviderFile(t.ctx, { fileId: retry.id }, { expectedVersion: retryApproved.version });
  const worklist = await providerWorklist(t.ctx, { providerId });
  expect(worklist).toEqual(expect.arrayContaining([expect.objectContaining({ id: instruction!.id, state: 'resent' })]));
  const retried = worklist.find(row => row.fileId === retry.id)!;
  expect(retryExport.csv).toBe(exported.csv.replace(instruction!.id, retried.id));
  await recordProviderDispatch(t.ctx, { fileId: retry.id, reference: 'DEMO-RETRY' }, { expectedVersion: retryExport.version });
  await expect(recordProviderResponse(t.ctx, { instructionId: retried.id, outcome: 'acknowledged', confirmedOn: date, reference: 'DEMO-ACK' }))
    .resolves.toMatchObject({ fileState: 'closed' });
  const duplicate = await prepareProviderFile(t.ctx, { providerId, cutoff: date, enrolmentIds: [enrolment.id], creditPeriod });
  await expect(approveProviderFile(approver.ctx, { fileId: duplicate.id }, { expectedVersion: duplicate.version }))
    .rejects.toMatchObject({ details: { rule: 'benefits.credit_already_approved' } });
  const coverage = (on = date) => providerCoverage(t.ctx, { enrolmentId: enrolment.id, date: on });
  await expect(coverage()).resolves.toBeNull();
  const inclusion = await prepareProviderFile(t.ctx, { providerId, cutoff: date, enrolmentIds: [enrolment.id] });
  await expect(coverage()).resolves.toMatchObject({ request: 'pending', coverage: 'unconfirmed' });
  const inclusionApproval = await approveProviderFile(approver.ctx, { fileId: inclusion.id }, { expectedVersion: inclusion.version });
  const inclusionExport = await exportProviderFile(t.ctx, { fileId: inclusion.id }, { expectedVersion: inclusionApproval.version });
  await recordProviderDispatch(t.ctx, { fileId: inclusion.id, reference: 'DEMO-INCLUSION' }, { expectedVersion: inclusionExport.version });
  const inclusionInstruction = (await providerWorklist(t.ctx, { providerId })).find(row => row.fileId === inclusion.id)!;
  const confirmedOn = LocalDate.addDays(date, 2);
  await recordProviderResponse(t.ctx, { instructionId: inclusionInstruction.id, outcome: 'acknowledged', confirmedOn, reference: 'DEMO-COVERAGE' });
  await expect(coverage()).resolves.toMatchObject({ coverage: 'unconfirmed' });
  await expect(coverage(confirmedOn)).resolves.toMatchObject({ request: 'confirmed', coverage: 'confirmed', confirmedOn, option: 'standard' });
});
