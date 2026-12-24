import { expect, it } from 'vitest';
import { intakeProviderInvoice, invoiceCopaymentTotals, invoiceVariances, publishPlanVersion, reconcileProviderInvoice, requestChange, requestEnrolment, resolveInvoiceVariance, savePlan } from '../../../server/areas/benefits';
import { createExternalParty } from '../../../server/areas/people';
import { COMMIT_JOB, VALIDATE_JOB, commitRun, getRun, startRun, validateRun, registerImportJobs } from '../../../server/kernel/import';
import { register as registerProviders } from '../../../server/composition/benefits/providers';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, grantFor, testLegalEntities } from '../../support';

it('rejects clinical columns and reconciles a billed enrolment that had ended', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [legalEntityId] = await testLegalEntities(t, 1);
  await grantFor(t, t, { capabilities: ['huvela.benefits.view', 'huvela.benefits.manage'], dataClasses: ['employment', 'payroll_financial'] });
  const start = LocalDate.parse('2026-10-01');
  const from = LocalDate.parse('2026-11-01');
  const worker = t.people.addRelationship({ name: 'Fictional worker', legalEntityId: legalEntityId!, start });
  const plan = await savePlan(t.ctx, { name: 'Fictional life plan', kind: 'life_insurance', delivery: 'provider' });
  const { id: providerId } = await createExternalParty(t.ctx, { type: 'organization', name: 'Fictional Provider', country: 'PT', roles: ['provider'] });
  await publishPlanVersion(t.ctx, { planId: plan.id, legalEntityId: legalEntityId!, providerId, from: start, source: 'policy', mode: 'hr_only', counting: 'fixed_monthly',
    currency: 'EUR', options: [{ code: 'standard', name: 'Standard', employer: '15', employee: '0' }] });
  const enrolment = await requestEnrolment(t.ctx, { relationshipId: worker.relationshipId, planId: plan.id, option: 'standard', date: start, channel: 'hr' });
  await requestChange(t.ctx, { enrolmentId: enrolment.id, kind: 'end', date: LocalDate.parse('2026-10-31'), reason: 'Fictional end' });
  const input = { providerId, legalEntityId: legalEntityId!, reference: 'DEMO-INVOICE', from,
    lines: [{ beneficiaryReference: enrolment.id, option: 'standard', amount: '15.00', currency: 'EUR' }] };
  const line = { ...input.lines[0]!, diagnosis: 'not accepted' };
  await expect(reconcileProviderInvoice(t.ctx, { ...input, lines: [line] })).rejects.toMatchObject({ code: 'invalid_input' });
  const metadata = { providerId, legalEntityId: legalEntityId!, reference: input.reference, from };
  const upload = (csv: string, name = 'benefits.invoice.csv') => intakeProviderInvoice(t.ctx, { ...metadata, file: { name, bytes: new TextEncoder().encode(csv) } });
  const header = 'beneficiary_reference,option,amount,currency,copayment';
  const data = `${enrolment.id},standard,15.00,EUR,2.75`;
  await expect(upload(`${header},diagnosis\n${data},private`)).rejects.toMatchObject({ code: 'invalid_input' });
  await expect(upload(`${header}\n${data},private`)).rejects.toMatchObject({ code: 'invalid_input' });
  await expect(upload(`${header}\n${data}`, 'benefits.invoice.xlsx')).rejects.toMatchObject({ code: 'invalid_input' });
  const invoice = await upload(`${header}\n${data}`);
  await expect(invoiceCopaymentTotals(t.ctx, { invoiceId: invoice.id })).resolves.toEqual([
    { personId: worker.personId, currency: 'EUR', amount: '2.75' },
  ]);
  const other = await createTestContext({ permissions: 'all' });
  await expect(invoiceCopaymentTotals(other.ctx, { invoiceId: invoice.id })).resolves.toEqual([]);
  const [variance] = await invoiceVariances(t.ctx, { invoiceId: invoice.id });
  expect(variance).toMatchObject({ kind: 'ended_still_billed', resolution: null });
  await resolveInvoiceVariance(t.ctx, { varianceId: variance!.id, resolution: 'credit_requested' }, { expectedVersion: variance!.version });
  await expect(invoiceVariances(t.ctx, { invoiceId: invoice.id })).resolves.toEqual([expect.objectContaining({ resolution: 'credit_requested' })]);

  registerProviders();
  registerImportJobs();
  const importHeader = `provider_id,legal_entity_id,reference,period_from,row_number,${header}`;
  const importRow = `${providerId},${legalEntityId},DEMO-IMPORT,${from},1,${data}`;
  const startImport = (csv: string) => startRun(t.ctx, { files: [{ name: 'benefits.invoice.csv', content: Buffer.from(csv).toString('base64') }], mode: 'changes', cutoverDate: from });
  await expect(startImport(`${importHeader},diagnosis\n${importRow},private`)).rejects.toMatchObject({ code: 'invalid_input' });
  const run = await startImport(`${importHeader}\n${importRow}`);
  await validateRun(t.ctx, { runId: run.id }, { expectedVersion: run.version });
  await t.jobs.run({ name: VALIDATE_JOB });
  const staged = await getRun(t.ctx, { runId: run.id });
  await commitRun(t.ctx, { runId: run.id }, { expectedVersion: staged.version });
  await t.jobs.run({ name: COMMIT_JOB });
  expect((await getRun(t.ctx, { runId: run.id })).state).toBe('committed');
  expect(await invoiceVariances(t.ctx, {})).toHaveLength(2);
});
