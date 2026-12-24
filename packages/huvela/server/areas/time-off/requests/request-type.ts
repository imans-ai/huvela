/**
 * The Request Type `time-off.request` on the approvals kernel (ADR 0007): who decides a Time Off
 * Request is the kernel's answer, never the area's.
 *
 * - Default route: the line manager, due in two business days with a reminder after one and the
 *   manager's manager added when overdue; the fallback is HR (holders of the HR generalist profile
 *   in scope). A manager who asks for themself is routed to their own manager by the kernel; a
 *   manager who asks on behalf of a report is skipped by the kernel's "nobody decides their own
 *   request" rule and the case goes to the next level or the fallback.
 * - Facts exported to route conditions (never a health or family fact): Legal Entity, category,
 *   type code, quantity and unit, days until the start, who asked, whether it exceeds the balance
 *   or is retroactive, whether it crosses a Blackout Period that warns (`crosses_blackout`; one
 *   that blocks refuses the request before a case opens). `touches_lock` and `worker_choice` are
 *   declared as conditions and are always `false`.
 * - `onResolved` runs the effect in the deciding transaction (`effect.ts`).
 */
import { defineRequestType } from '../../../kernel/approvals';
import { applyResolution } from './effect';
import { myRequestPage } from './kinds';

export const TIME_OFF_REQUEST_TYPE = 'time-off.request';

export const timeOffRequestType = defineRequestType({
  key: TIME_OFF_REQUEST_TYPE,
  labelKey: 'huvela.time_off_requests.request_types.request',
  subjectKind: 'time_off_request',
  facts: {
    legal_entity: 'legal_entity',
    category: 'code',
    type: 'code',
    quantity: 'number',
    unit: 'code',
    days_until_start: 'number',
    requested_by: 'code',
    exceeds_balance: 'boolean',
    is_retroactive: 'boolean',
    crosses_blackout: 'boolean',
    touches_lock: 'boolean',
    worker_choice: 'boolean',
  },
  defaultRoute: {
    stages: [{
      key: 'manager',
      label: 'huvela.time_off_requests.stages.manager',
      approvers: [{ kind: 'line_manager', level: 1 }],
      quorum: { kind: 'any' },
      due: { amount: 2, unit: 'business_days' },
      reminders: [1],
      escalation: { kind: 'line_manager', level: 2 },
    }],
    fallback: { kind: 'profile_holders', profile: 'hr_generalist' },
  },
  link: subject => myRequestPage(subject.id),
  onResolved: applyResolution,
});
