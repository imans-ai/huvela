/**
 * Composition registration of operation group `plans` of the `goals` area (ADR 0174): its subject
 * kinds and capabilities, the Involvement Rule `goals.participation` through which Contributors,
 * Reporters and named viewers read the goal they take part in, and its Person Record tab in the
 * `people` area's registry. Run at boot by `server/composition/goals.ts`, in the group order.
 */
import { GOALS_USE, PARTICIPATION_ROLES, acknowledgementReminder, assignmentReminderType, captureBaseline, goalImportSheets, goalKind, goalPlanRequest, goalsTab, participationMembers, planApproverMemberships, planLockWork, registerPlans, remindAcknowledgement, retryInitial, retryInitialGoals } from '../../areas/goals';
import { registerRequestType } from '../../kernel/approvals';
import { registerNotificationType } from '../../kernel/notifications';
import { registerWorkHandler } from '../../kernel/scheduler';
import { registerRecordTabRule } from '../../areas/people/ports';
import { registerInvolvementRule } from '../../kernel/access';
import { registerSheet } from '../../kernel/import';
import { registerGoalJourneyActions } from './journeys';

export function register(): void {
  registerPlans();
  registerGoalJourneyActions();
  registerWorkHandler(retryInitialGoals, retryInitial);
  for (const sheet of goalImportSheets) registerSheet(sheet);
  registerRequestType(goalPlanRequest);
  registerNotificationType(assignmentReminderType);
  registerWorkHandler(acknowledgementReminder, remindAcknowledgement);
  registerWorkHandler(planLockWork, captureBaseline);
  registerInvolvementRule({
    id: 'goals.plan_approval',
    subjectKind: goalPlanRequest.subjectKind,
    roles: { plan_approver: ['performance'] },
    capabilities: [GOALS_USE],
    members: planApproverMemberships,
  });
  registerInvolvementRule({
    id: 'goals.participation',
    subjectKind: goalKind,
    roles: PARTICIPATION_ROLES,
    capabilities: [GOALS_USE],
    members: participationMembers,
  });
  registerRecordTabRule(goalsTab);
}
