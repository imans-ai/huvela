/**
 * What the approvals module registers at boot, called from its composition file: its subject
 * kinds, its Notification types, the handlers of its due work, its subscriptions (management
 * changes from the people area, Grant changes from the access module), the demo Request Types and
 * how its Person ids move when two Persons are merged.
 */
import { grantCreated, grantEnded } from '../access';
import { subjectKinds } from '../ids';
import { registerNotificationType } from '../notifications';
import { subscribe } from '../outbox';
import { registerMergeRepoint } from '../people-port';
import { registerWorkHandler } from '../scheduler';
import { demoBatchType, demoExpenseType } from './demo-types';
import { approvalCaseKind, approvalRouteVersionKind, approverSubstituteKind, demoRequestKind } from './kinds';
import { awayManagerType, awaySubstituteType } from './away';
import { approvalsMergeRepoint } from './merge';
import { caseOutcomeType, stepAssignedType, stepReminderType } from './notices';
import { registerRequestType } from './ports';
import { escalate, expire, managementChanged, onManagementChanged, remind, reresolveOpenCases } from './reactions';
import { caseExpiryWork, reminderWork, reresolveWork, stageDueWork } from './work';

export function registerApprovals(): void {
  for (const kind of [approvalCaseKind, approvalRouteVersionKind, approverSubstituteKind, demoRequestKind]) subjectKinds.register(kind, 'approvals');
  for (const type of [stepAssignedType, stepReminderType, caseOutcomeType, awaySubstituteType, awayManagerType]) registerNotificationType(type);
  registerWorkHandler(stageDueWork, (ctx, work) => escalate(ctx, work.payload));
  registerWorkHandler(reminderWork, (ctx, work) => remind(ctx, work.payload));
  registerWorkHandler(caseExpiryWork, (ctx, work) => expire(ctx, work.payload));
  registerWorkHandler(reresolveWork, async (ctx, work) => {
    await reresolveOpenCases(ctx, work.payload.reason);
  });
  subscribe(managementChanged, { name: 'approvals.reresolveManagement', handle: onManagementChanged });
  subscribe(grantCreated, {
    name: 'approvals.reresolveGrantCreated',
    async handle(ctx) {
      await reresolveOpenCases(ctx, 'grants');
    },
  });
  subscribe(grantEnded, {
    name: 'approvals.reresolveGrantEnded',
    async handle(ctx) {
      await reresolveOpenCases(ctx, 'grants');
    },
  });
  registerRequestType(demoExpenseType);
  registerRequestType(demoBatchType);
  registerMergeRepoint(approvalsMergeRepoint);
}
