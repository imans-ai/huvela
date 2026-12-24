/**
 * What the `feedback` group registers at boot, called from its composition file: the subject kinds
 * of its records, `huvela.performance.moderate` as a capability reached only through a Grant, the
 * notification types, the expiry of a Feedback Request, the withdrawn-feedback clock and the two
 * Inbox sources. Feedback is read and written under `huvela.performance.participate`, which the
 * spine registers on the self and reporting-line rules.
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { registerInboxSource } from '../../../kernel/inbox';
import { registerNotificationType } from '../../../kernel/notifications';
import { registerItemClock } from '../../../kernel/privacy';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { PERFORMANCE_MODERATE, feedbackInvitationKind, feedbackKind, feedbackReportKind, feedbackRequestKind } from './common';
import { invitationsSource, moderationSource } from './inbox';
import { expireRequest } from './requests';
import { NOTIFICATION_TYPES, requestExpiresWork, withdrawnClock } from './signals';

export function registerFeedback(): void {
  for (const kind of [feedbackKind, feedbackRequestKind, feedbackInvitationKind, feedbackReportKind]) subjectKinds.register(kind, 'performance');
  registerCapability(PERFORMANCE_MODERATE, { owner: 'performance', self: 'none', manager: 'none' });
  for (const type of NOTIFICATION_TYPES) registerNotificationType(type);
  registerWorkHandler(requestExpiresWork, async (ctx, work) => expireRequest(ctx, work.payload.requestId));
  registerItemClock(withdrawnClock);
  registerInboxSource(invitationsSource);
  registerInboxSource(moderationSource);
}
