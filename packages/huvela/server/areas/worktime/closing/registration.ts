/**
 * What the `closing` group registers at boot, from its composition part: subject kinds, the
 * notification type, the due work of the period roll and of the statement's response window, the
 * area's own capability for the manager's review (`huvela.time.review`: no self rule, a write over
 * the reporting line), and the reactions to a termination (the final sheet), its cancellation and a
 * cancelled relationship (its sheets discarded). `huvela.time.close` and `huvela.time.view` stay
 * Grant-only.
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { subscribe } from '../../../kernel/outbox';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { movementApplied, movementCancelled, relationshipCancelled } from '../../people';
import { registerAcquisitionReviewDeadline } from '../results';
import { acquisitionReviewDeadline, periodRollWork, rollPeriod } from './calendars';
import { REVIEW_CAPABILITY, carriedDifferenceKind, periodCalendarKind, timePeriodKind, timeSheetKind } from './kinds';
import { sheetReopenedType } from './notices';
import { onRelationshipCancelled, onTermination, onTerminationCancelled } from './reactions';
import { markNotAcknowledged, statementResponseWork } from './statement';

export function registerClosing(): void {
  registerAcquisitionReviewDeadline(acquisitionReviewDeadline);
  for (const kind of [timeSheetKind, timePeriodKind, periodCalendarKind, carriedDifferenceKind]) subjectKinds.register(kind, 'worktime');
  registerNotificationType(sheetReopenedType);
  registerWorkHandler(periodRollWork, rollPeriod);
  registerWorkHandler(statementResponseWork, markNotAcknowledged);
  registerCapability(REVIEW_CAPABILITY, { owner: 'worktime', self: 'none', manager: 'write' });
  subscribe(movementApplied, { name: 'worktime.finalSheetOnTermination', handle: onTermination });
  subscribe(movementCancelled, { name: 'worktime.finalSheetOnTerminationCancelled', handle: onTerminationCancelled });
  subscribe(relationshipCancelled, { name: 'worktime.discardSheetsOnCancellation', handle: onRelationshipCancelled });
}
