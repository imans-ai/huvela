/**
 * What the `feedback` group tells people and schedules. There is no outbox event for Feedback.
 *
 * - Notifications, in the app, never carrying the text: `performance.feedback_received` to the
 *   recipient; `performance.feedback_requested` to each invitee; `performance.feedback_declined`
 *   and `performance.feedback_expired` to the asker; `performance.feedback_moderated` to the
 *   reporter and the author. All optional.
 * - Due work `performance.feedbackRequestExpires`: the day after a request's due date its pending
 *   invitations expire and the asker is told. The same state is computed at read time, so a stalled
 *   tick still shows them expired.
 * - The item clock `performance.withdrawn_feedback`: a withdrawn Feedback is kept restricted
 *   90 days, then proposed for disposal, which deletes it with its reports.
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineNotificationType } from '../../../kernel/notifications';
import { defineItemClock } from '../../../kernel/privacy';
import { defineWorkKind } from '../../../kernel/scheduler';
import { MY_GROWTH_PAGE, TEAM_GROWTH_PAGE, feedbackKind } from './common';
import { WITHDRAWN_DAYS } from './domain/visibility';
import { performanceFeedback, performanceFeedbackInvitation, performanceFeedbackReport } from './schema';

const CATEGORY = 'huvela.performance.feedback.notifications.category';

/** The processing activity of Feedback, declared in `privacy.ts`. */
export const FEEDBACK_ACTIVITY = 'performance.feedback';

const common = { channels: ['in_app'], mandatory: false, sensitivity: 'normal', categoryKey: CATEGORY } as const;

export const receivedType = defineNotificationType({
  ...common,
  key: 'performance.feedback_received',
  labelKey: 'huvela.performance.feedback.notifications.received.label',
  titleKey: 'huvela.performance.feedback.notifications.received.title',
  bodyKey: 'huvela.performance.feedback.notifications.received.body',
  params: { author: 'directory' },
  link: () => MY_GROWTH_PAGE,
});

export const requestedType = defineNotificationType({
  ...common,
  key: 'performance.feedback_requested',
  labelKey: 'huvela.performance.feedback.notifications.requested.label',
  titleKey: 'huvela.performance.feedback.notifications.requested.title',
  bodyKey: 'huvela.performance.feedback.notifications.requested.body',
  params: { asker: 'directory', subject: 'directory', dueOn: null },
  link: () => MY_GROWTH_PAGE,
});

/** The asker's page: their own Growth when they asked about themselves, My team's when about a report. */
const askerPage = ({ params }: { params: Readonly<Record<string, string | number>> }) => (params.askedAs === 'manager' ? TEAM_GROWTH_PAGE : MY_GROWTH_PAGE);

export const declinedType = defineNotificationType({
  ...common,
  key: 'performance.feedback_declined',
  labelKey: 'huvela.performance.feedback.notifications.declined.label',
  titleKey: 'huvela.performance.feedback.notifications.declined.title',
  bodyKey: 'huvela.performance.feedback.notifications.declined.body',
  params: { invitee: 'directory', askedAs: null },
  link: askerPage,
});

export const expiredType = defineNotificationType({
  ...common,
  key: 'performance.feedback_expired',
  labelKey: 'huvela.performance.feedback.notifications.expired.label',
  titleKey: 'huvela.performance.feedback.notifications.expired.title',
  bodyKey: 'huvela.performance.feedback.notifications.expired.body',
  params: { count: null, askedAs: null },
  link: askerPage,
});

export const moderatedType = defineNotificationType({
  ...common,
  key: 'performance.feedback_moderated',
  labelKey: 'huvela.performance.feedback.notifications.moderated.label',
  titleKey: 'huvela.performance.feedback.notifications.moderated.title',
  bodyKey: 'huvela.performance.feedback.notifications.moderated.body',
  params: { outcome: null },
  link: () => MY_GROWTH_PAGE,
});

export const NOTIFICATION_TYPES = [receivedType, requestedType, declinedType, expiredType, moderatedType] as const;

/** The day after a request's due date: its pending invitations expire. */
export const requestExpiresWork = defineWorkKind('performance.feedbackRequestExpires', z.object({ requestId: Id.schema }));

export const withdrawnClock = defineItemClock({
  key: 'performance.withdrawn_feedback',
  activity: FEEDBACK_ACTIVITY,
  itemKind: feedbackKind,
  triggers: [{ field: 'withdrawnOn', afterDays: WITHDRAWN_DAYS }],
  dispose: async (ctx, item) => {
    const organizationId = ctx.organization.id;
    await ctx.tx.update(performanceFeedbackInvitation).set({ feedbackId: null })
      .where(and(eq(performanceFeedbackInvitation.organizationId, organizationId), eq(performanceFeedbackInvitation.feedbackId, item.item.id)));
    await ctx.tx.delete(performanceFeedbackReport)
      .where(and(eq(performanceFeedbackReport.organizationId, organizationId), eq(performanceFeedbackReport.feedbackId, item.item.id)));
    await ctx.tx.delete(performanceFeedback)
      .where(and(eq(performanceFeedback.organizationId, organizationId), eq(performanceFeedback.id, item.item.id)));
  },
});
