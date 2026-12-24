/**
 * What the group registers at boot, called from its composition file: its subject kinds and the
 * Request Type `pay.classification` ("Default Approval Routes": one stage of holders of
 * `huvela.pay.classify`, excluding the proposer, which the approvals kernel does for the requester;
 * the sole-authority exception is allowed and recorded). The holders are those of the payroll
 * approver reference profile (`payroll.payroll_approver`, shipped by the `payroll` area), the
 * profile that carries `huvela.pay.classify`; the administrator is the fallback.
 */
import { defineRequestType } from '../../../kernel/approvals';
import { subjectKinds } from '../../../kernel/ids';
import { decideClassification } from './elements';
import { CLASSIFICATION_REQUEST, PAYROLL_APPROVER_PROFILE, payClassificationKind, payElementKind } from './kinds';

export const classificationRequestType = defineRequestType({
  key: CLASSIFICATION_REQUEST,
  labelKey: 'huvela.pay.elements.request_type',
  subjectKind: payClassificationKind,
  facts: { legal_entity: 'legal_entity' },
  defaultRoute: {
    stages: [
      {
        key: 'classify',
        label: 'huvela.pay.elements.stages.classify',
        approvers: [{ kind: 'profile_holders', profile: PAYROLL_APPROVER_PROFILE }],
        quorum: { kind: 'any' },
      },
    ],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
  },
  link: () => '/huvela/settings/pay',
  async onResolved(ctx, resolution) {
    await decideClassification(ctx, { classificationId: resolution.subject.id, caseId: resolution.caseId, state: resolution.state });
  },
});

export function registerPayElements(): void {
  subjectKinds.register(payElementKind, 'pay');
  subjectKinds.register(payClassificationKind, 'pay');
}
