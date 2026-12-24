import { expect, it } from 'vitest';
import { adjustAward, awards, calculateRun, deliver, recordRecovery, recordResults, recordSettlement, registerGoalResults, registerPayInputs, savePlan, publishPlanVersion, submitRun, variablePeriods } from '../../../server/areas/compensation';
import { defaults as compensationDefaults } from '../../../server/areas/compensation/defaults';
import { privacy } from '../../../server/areas/compensation/variable/privacy';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import type { Id } from '../../../server/kernel/ids';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { accessAdministrator, createTestContext, grantFor, linkFor, seen, testLegalEntities } from '../../support';

const period = { from: LocalDate.parse('2026-01-01'), to: LocalDate.parse('2026-09-30') };
const payments = [LocalDate.parse('2026-12-15')];
const capabilities = ['huvela.variable_pay.manage', 'huvela.variable_pay.deliver', 'huvela.compensation.export'] as const;
registerDefaults('access', accessDefaults);
registerDefaults('compensation', compensationDefaults);
registerProcessingDeclarations(privacy.map(declaration => ({ module: 'compensation', declaration })));

async function fixtures() {
  const t = await createTestContext({ permissions: 'all' });
  const [entity, other] = await testLegalEntities(t, 2);
  const legalEntityId = entity!;
  const employee = t.people.addRelationship({ name: 'Lia', legalEntityId, start: period.from });
  const approverPerson = t.people.addRelationship({ name: 'Rui', legalEntityId: other!, start: period.from });
  await grantFor(t, t, { capabilities: [...capabilities] });
  await ensureDefaults(t.ctx);
  const admin = await accessAdministrator(t);
  const approver = await t.asUser({ id: 'variable-approver' }, { permissions: ['huvela.approvals.decide', 'huvela.compensation.read'] });
  await linkFor(t, approver, approverPerson.personId);
  await seen(approver);
  const profile = (await listProfiles(admin.ctx, {})).find(row => row.key === 'compensation.compensation_specialist');
  expect(profile).toBeDefined();
  await grantAccess(admin.ctx, { userId: approver.session.user.id, profileId: profile!.id, legalEntityIds: [legalEntityId], reason: 'Specialist' });
  const approve = async (caseId: Id) => {
    const state = await caseState(t.ctx, { caseId });
    await decideCase(approver.ctx, { caseId, outcome: 'approved' }, { expectedVersion: state!.version });
  };
  return { t, legalEntityId, employee, approve };
}

it('approves immutable commission terms, hands off one instruction and reconciles separately', async () => {
  const { t, legalEntityId, employee, approve } = await fixtures();
  const items: string[] = [];
  const unregister = registerPayInputs({
    classes: async () => ['commission'],
    submit: async (_ctx, instructions) => {
      items.push(...instructions.map(row => row.key));
      return new Map(instructions.map(row => [row.key, { status: 'accepted' }]));
    },
    withdraw: async () => ({ status: 'accepted' }),
    status: async (_ctx, keys) => new Map(keys.map(key => [key, 'paid'])),
  });
  try {
    const plan = await savePlan(t.ctx, { name: 'Imported commission', legalEntityId, currency: 'EUR', kind: 'commission', payElementClass: 'commission' });
    const version = await publishPlanVersion(t.ctx, { planId: plan.id, terms: { period, payments, eligibility: [], shape: { kind: 'imported_amount' }, proration: 'none' } });
    await expect(calculateRun(t.ctx, { versionId: version.id, installment: 1 })).rejects.toMatchObject({ details: { rule: 'plan_not_approved' } });
    await approve(version.approvalCaseId);
    await recordResults(t.ctx, { versionId: version.id, results: [{ measure: 'amount', scopeRef: employee.relationshipId, value: '125.75', source: 'import', evidence: 'Commission ledger' }] });
    const run = await calculateRun(t.ctx, { versionId: version.id, installment: 1 });
    const pending = await submitRun(t.ctx, { runId: run.id }, { expectedVersion: run.version });
    await approve(pending.approvalCaseId!);
    await deliver(t.ctx, { runId: run.id, channel: 'payroll' });
    await deliver(t.ctx, { runId: run.id, channel: 'payroll' });
    const [before] = await awards(t.ctx, { runId: run.id });
    expect(before).toMatchObject({ decision: 'approved', delivery: 'accepted', settlement: 'unknown' });
    expect(items).toEqual([`${before!.id}:1`]);
    const paid = await recordSettlement(t.ctx, { awardId: before!.id }, { expectedVersion: before!.version });
    expect(paid.settlement).toBe('paid');
    await recordRecovery(t.ctx, { awardId: before!.id, amount: '25.75', reason: 'Duplicate external credit' });
    await expect(recordRecovery(t.ctx, { awardId: before!.id, amount: '100.01', reason: 'Exceeds settlement' })).rejects.toMatchObject({ details: { rule: 'recovery_exceeds_paid' } });
  }
  finally {
    unregister();
  }
});

it('lists a sealed but unmeasured goal for a decision and watches its stream', async () => {
  const { t, legalEntityId, employee, approve } = await fixtures();
  const unregister = registerGoalResults({ goalResults: async () => new Map([[employee.relationshipId, [{ ref: 'goal', attainment: null, final: true }]]]) });
  try {
    const plan = await savePlan(t.ctx, { name: 'Goal bonus', legalEntityId, currency: 'EUR', kind: 'bonus', payElementClass: 'bonus' });
    const version = await publishPlanVersion(t.ctx, { planId: plan.id, terms: {
      period, payments, eligibility: [], proration: 'days', target: { amount: '1000' },
      shape: { kind: 'target_x_curve', cap: '1', measures: [{ code: 'goal', source: 'goals', weight: '1', fallback: '1', curve: [{ at: '1', payout: '1' }] }] },
    } });
    await approve(version.approvalCaseId);
    const run = await calculateRun(t.ctx, { versionId: version.id, installment: 1 });
    const [line] = await awards(t.ctx, { runId: run.id });
    expect(line).toMatchObject({ amount: null, missing: ['goal'] });
    expect(await variablePeriods.locks(t.ctx)).toEqual(expect.arrayContaining([expect.objectContaining({ watches: [{ stream: 'goals.result', subjectId: employee.relationshipId }] })]));
    await expect(submitRun(t.ctx, { runId: run.id }, { expectedVersion: run.version })).rejects.toMatchObject({ details: { rule: 'unresolved_awards' } });
    await adjustAward(t.ctx, { awardId: line!.id, amount: '25', reason: 'Reviewed evidence' }, { expectedVersion: line!.version });
    await expect(adjustAward(t.ctx, { awardId: line!.id, amount: '20', reason: 'Stale version' }, { expectedVersion: line!.version })).rejects.toMatchObject({ code: 'version_conflict' });
  }
  finally {
    unregister();
  }
});
