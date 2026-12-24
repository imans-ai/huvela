/**
 * What the group registers at boot, called from its composition file: its subject kinds, the
 * capability its reads go through and the Request Type `pay.collective_adjustment` ("Default
 * Approval Routes": stage 1, HR over the Legal Entity of the batch; stage 2, a payroll approver;
 * sole authority off). The pack port, the Rule Parameters and the stream are registered by the
 * composition file itself. The rows are read under `huvela.pay.view`, which the base group
 * registers as a Grant only (a manager and the person reach nothing of pay).
 */
import { defineRequestType } from '../../../kernel/approvals';
import { subjectKinds } from '../../../kernel/ids';
import { PAYROLL_APPROVER_PROFILE } from '../elements/kinds';
import { onAdjustmentResolved } from './adjustments';
import { ADJUSTMENT_REQUEST, HR_PROFILE, collectiveAdjustmentKind, lapsedClauseKind } from './kinds';

export const adjustmentRequestType = defineRequestType({
  key: ADJUSTMENT_REQUEST,
  labelKey: 'huvela.pay.adjustments.request_type',
  subjectKind: collectiveAdjustmentKind,
  facts: { legal_entity: 'legal_entity', size: 'number' },
  batch: true,
  defaultRoute: {
    stages: [
      {
        key: 'hr',
        label: 'huvela.pay.adjustments.stages.hr',
        approvers: [{ kind: 'profile_holders', profile: HR_PROFILE, dataClass: 'employment' }],
        quorum: { kind: 'any' },
        due: { amount: 5, unit: 'business_days' },
      },
      {
        key: 'payroll_approver',
        label: 'huvela.pay.adjustments.stages.payroll_approver',
        approvers: [{ kind: 'profile_holders', profile: PAYROLL_APPROVER_PROFILE, dataClass: 'compensation' }],
        quorum: { kind: 'any' },
        due: { amount: 3, unit: 'business_days' },
      },
    ],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
    expiry: { amount: 60, unit: 'calendar_days' },
  },
  link: subject => `/huvela/pay/adjustments/${subject.id}`,
  onResolved: onAdjustmentResolved,
});

export function registerPayAdjustments(): void {
  subjectKinds.register(collectiveAdjustmentKind, 'pay');
  subjectKinds.register(lapsedClauseKind, 'pay');
}
