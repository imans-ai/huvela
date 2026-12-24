/**
 * The personal data the `notifications` kernel module holds, as Processing Registry declarations.
 * Read by the composition root.
 *
 * Notifications name their recipient (a Person or a Host User) and carry parameters of no sensitive
 * Data Class (a name, a count); preferences say which channels a user muted. The purpose is telling
 * people what happened in their work and about access to their data (break-glass notices are part
 * of the security measures of LGPD arts. 46 to 49); the basis is the legitimate interest of
 * running the employment relationship. They are short-lived: a Notification proves no delivery and
 * nothing depends on it, so a Person's Notifications are erased with the rest of their data.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { notification, notificationBatchEvent, notificationPreference } from './schema';

/** A Person's Notifications, for an access request. */
async function notificationsOf(ctx: OperationContext, personId: Id): Promise<unknown> {
  return ctx.tx.select({
    type: notification.type,
    subjectKind: notification.subjectKind,
    params: notification.params,
    occurredAt: notification.occurredAt,
    readAt: notification.readAt,
  }).from(notification)
    .where(and(eq(notification.organizationId, ctx.organization.id), eq(notification.recipientPersonId, personId)))
    .orderBy(asc(notification.occurredAt));
}

/** Erases a Person's Notifications (their deliveries go with them) and the batch keys counted for them. */
async function eraseNotifications(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(notification)
    .where(and(eq(notification.organizationId, ctx.organization.id), eq(notification.recipientPersonId, personId)));
  await ctx.tx.delete(notificationBatchEvent)
    .where(and(eq(notificationBatchEvent.organizationId, ctx.organization.id), eq(notificationBatchEvent.recipientKey, `person:${personId}`)));
}

export const privacy = [
  {
    activity: 'notifications.notices',
    purposeKey: 'huvela.notifications.privacy.notices',
    dataClasses: ['directory'],
    tables: [notification, notificationPreference],
    legalBasis: 'legitimate_interest',
    retention: 'notifications.notices',
    export: notificationsOf,
    erase: eraseNotifications,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
