/**
 * What the group registers at boot, called from its composition file: its subject kind, the
 * capabilities its commands go through and the Request Type `pay.account_change` ("Default Approval
 * Routes": one stage of payroll approvers, excluding the worker and the requester; no sole
 * authority). The notification type and the Brazil pack's payment schemes are registered by the
 * composition file itself.
 *
 * - `huvela.pay.manage`: a Grant only (HR records pay facts; a manager reaches nothing of pay).
 * - `huvela.pay.request_account`: the worker's own request, under the self rule only, for workers.
 */
import { registerCapability } from '../../../kernel/access';
import { defineRequestType } from '../../../kernel/approvals';
import { subjectKinds } from '../../../kernel/ids';
import { PAYROLL_APPROVER_PROFILE } from '../elements/kinds';
import { accountRequestExcluded, onAccountRequestResolved } from './accounts';
import { ACCOUNT_REQUEST, accountRequestKind } from './kinds';

export const accountRequestType = defineRequestType({
  key: ACCOUNT_REQUEST,
  labelKey: 'huvela.pay.accounts.request_type',
  subjectKind: accountRequestKind,
  facts: { legal_entity: 'legal_entity' },
  soleAuthority: false,
  excludedPersons: (ctx, input) => accountRequestExcluded(ctx, input),
  defaultRoute: {
    stages: [
      {
        key: 'payroll_approver',
        label: 'huvela.pay.accounts.stages.payroll_approver',
        approvers: [{ kind: 'profile_holders', profile: PAYROLL_APPROVER_PROFILE, dataClass: 'payroll_financial' }],
        quorum: { kind: 'any' },
        due: { amount: 3, unit: 'business_days' },
      },
    ],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
    expiry: { amount: 30, unit: 'calendar_days' },
  },
  link: () => '/huvela/pay/accounts',
  onResolved: onAccountRequestResolved,
});

export function registerPayAccounts(): void {
  subjectKinds.register(accountRequestKind, 'pay');
  registerCapability('huvela.pay.request_account', { owner: 'pay', self: 'write', manager: 'none' });
}
