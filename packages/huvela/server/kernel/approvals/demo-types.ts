/**
 * The demo Request Types: fictional requests that only a demo Organization may open, so cases,
 * routes, Substitutes and the decision panel can be seen before a real area registers its own.
 * Registered at boot like any type; `demoOnly` keeps them out of every other Organization's lists
 * and refuses opening one there. They change nothing when a case resolves.
 *
 * - `approvals.demo_expense`: an expense claim with an amount. Default route: the line manager,
 *   due in three business days with a reminder and escalation to the manager's manager, expiring
 *   after thirty days; fallback: holders of the administrator profile. The demo publishes a variant
 *   with an HR stage above an amount.
 * - `approvals.demo_batch`: a batch of Employment Relationships decided by one HR holder covering all.
 */
import { defineRequestType } from './ports';

const ADMINISTRATORS = { kind: 'profile_holders', profile: 'administrator' } as const;

export const demoExpenseType = defineRequestType({
  key: 'approvals.demo_expense',
  labelKey: 'huvela.approvals.request_types.demo_expense',
  subjectKind: 'approval_demo_request',
  facts: { amount: 'number', category: 'code' },
  demoOnly: true,
  defaultRoute: {
    stages: [{
      key: 'manager',
      label: 'huvela.approvals.demo.stages.manager',
      approvers: [{ kind: 'line_manager', level: 1 }],
      quorum: { kind: 'all' },
      due: { amount: 3, unit: 'business_days' },
      reminders: [2],
      escalation: { kind: 'line_manager', level: 2 },
    }],
    fallback: ADMINISTRATORS,
    expiry: { amount: 30, unit: 'calendar_days' },
  },
  async onResolved() {
    // A demo request has no effect of its own.
  },
});

export const demoBatchType = defineRequestType({
  key: 'approvals.demo_batch',
  labelKey: 'huvela.approvals.request_types.demo_batch',
  subjectKind: 'approval_demo_request',
  facts: {},
  batch: true,
  demoOnly: true,
  defaultRoute: {
    stages: [{
      key: 'hr',
      label: 'huvela.approvals.demo.stages.hr',
      approvers: [{ kind: 'profile_holders', profile: 'hr_generalist' }],
      quorum: { kind: 'any' },
    }],
    fallback: ADMINISTRATORS,
  },
  async onResolved() {
    // A demo request has no effect of its own.
  },
});
