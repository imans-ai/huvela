import { type Resolution, defineRequestType } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { publish } from '../../../kernel/outbox';
import { reviewPayment } from './delivery';
import { PLAN_APPROVAL, TARGET_APPROVAL } from './plans';
import { awardRunApproved, variablePlanPublished } from './ports';
import { RUN_APPROVAL } from './runs';
import { awardRun } from './schema';
import { auditAward, awardKind, awardOf, overrideKind, rowsOf, runKind, runOf, updateAward, updateRun, versionKind } from './store';

export const SPOT_APPROVAL = 'compensation.spot_award';
const label = 'huvela.compensation.variable';
const specialist = { kind: 'profile_holders', profile: 'compensation.compensation_specialist', dataClass: 'compensation' } as const;
const administrator = { kind: 'profile_holders', profile: 'administrator' } as const;
const stage = { quorum: { kind: 'any' }, due: { amount: 5, unit: 'business_days' } } as const;

async function resolveRun(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const run = await runOf(ctx, resolution.subject.id, true);
  if (run.state !== 'in_approval' || run.approvalCaseId !== resolution.caseId) return;
  const granted = resolution.state === 'approved';
  let accepted = 0;
  if (granted) {
    for (const row of await rowsOf(ctx, run.id, true)) {
      if (row.decision === 'cancelled') continue;
      const refusal = await reviewPayment(ctx, row);
      const saved = await updateAward(ctx, row, { decision: refusal ? 'cancelled' : 'approved', ...(refusal ? { delivery: 'rejected', deliveryReason: refusal } : {}) });
      if (!refusal) accepted++;
      await auditAward(ctx, refusal ? 'payment_refused' : 'approved', saved);
    }
  }
  const saved = await updateRun(ctx, run, { state: granted ? accepted ? 'approved' : 'closed' : 'in_review' });
  const subject = { kind: runKind, id: run.id, legalEntityId: resolution.subject.legalEntityId ?? undefined };
  if (granted) await publish(ctx, awardRunApproved, { subject, data: { runId: run.id } });
  await recordAuditEvent(ctx, { action: 'compensation.award_run.resolved', subject, changes: [{ table: awardRun, id: saved.id, fields: [awardRun.state] }] });
}

export const variableRequestTypes = [
  defineRequestType({
    key: PLAN_APPROVAL, subjectKind: versionKind, labelKey: `${label}.publish`, soleAuthority: false,
    facts: { needs_payroll: 'boolean' },
    defaultRoute: { stages: [
      { ...stage, key: 'specialist', approvers: [specialist] },
      { ...stage, key: 'payroll', approvers: [{ kind: 'profile_holders', profile: 'payroll_analyst' }], conditions: [{ fact: 'needs_payroll', operator: 'eq', value: true }] },
    ], fallback: administrator },
    async onResolved(ctx, resolution) {
      if (resolution.state === 'approved') await publish(ctx, variablePlanPublished, { subject: { kind: versionKind, id: resolution.subject.id }, data: { versionId: resolution.subject.id } });
    },
  }),
  defineRequestType({
    key: TARGET_APPROVAL, subjectKind: overrideKind, labelKey: `${label}.override`, soleAuthority: false,
    facts: {}, defaultRoute: { stages: [{ ...stage, key: 'specialist', approvers: [specialist] }], fallback: administrator },
    async onResolved() {},
  }),
  defineRequestType({
    key: RUN_APPROVAL, subjectKind: runKind, labelKey: `${label}.submit`, soleAuthority: false,
    facts: { budget_exceeded: 'boolean' },
    defaultRoute: { stages: [
      { ...stage, key: 'specialist', approvers: [specialist] },
      { ...stage, key: 'budget_authority', approvers: [administrator], conditions: [{ fact: 'budget_exceeded', operator: 'eq', value: true }] },
    ], fallback: administrator },
    link: subject => `/huvela/compensation/variable/runs/${subject.id}`,
    onResolved: resolveRun,
  }),
  defineRequestType({
    key: SPOT_APPROVAL, subjectKind: awardKind, labelKey: `${label}.nominate`, soleAuthority: false,
    facts: { nominator: 'relationship', budget_exceeded: 'boolean' },
    defaultRoute: { stages: [
      { ...stage, key: 'manager', approvers: [{ kind: 'line_manager_of_fact', fact: 'nominator', level: 1 }] },
      { ...stage, key: 'specialist', approvers: [specialist], conditions: [{ fact: 'budget_exceeded', operator: 'eq', value: true }] },
    ], fallback: administrator },
    async onResolved(ctx, resolution) {
      const row = await awardOf(ctx, resolution.subject.id, true);
      if (row.approvalCaseId !== resolution.caseId || row.decision !== 'calculated') return;
      const saved = await updateAward(ctx, row, { decision: resolution.state === 'approved' ? 'approved' : 'cancelled' });
      await auditAward(ctx, resolution.state === 'approved' ? 'approved' : 'cancelled', saved);
    },
  }),
] as const;
