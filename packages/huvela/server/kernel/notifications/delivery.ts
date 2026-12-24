/**
 * External delivery: after the commit that emitted a Notification, the outbox hands its external
 * channels to this module's subscriber, which hands each to the channel's adapter.
 *
 * - A demo Organization never transmits anything: the delivery is recorded as refused.
 * - With no adapter registered (the Host has no mail seam), or no Host User linked to
 *   the recipient Person, the delivery is recorded as not available and nothing fails.
 * - An adapter that throws makes the outbox try again later.
 *
 * An adapter receives a generic notice and a link back into Huvela, never the parameters.
 */
import { and, eq } from 'drizzle-orm';
import { linkedUserOf } from '../access';
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import type { OutboxEvent, Subscriber } from '../outbox';
import { isDemoOrganization } from '../seeding';
import { channelAdapter } from './ports';
import { type DeliveryState, notification, notificationDelivery } from './schema';

/** Copy key of the generic notice an external channel carries. */
export const CHANNEL_NOTICE_KEY = 'huvela.notifications.channel.notice';

/** The Huvela route of one Notification: it marks it read and shows where it leads. */
export const notificationRoute = (id: Id): string => `/huvela/me/notifications/${id}`;

async function deliver(ctx: CommandContext, event: OutboxEvent<{ notificationId: Id }>): Promise<void> {
  const id = event.data.notificationId;
  const [row] = await ctx.tx.select({ personId: notification.recipientPersonId, userId: notification.recipientUserId }).from(notification)
    .where(and(eq(notification.organizationId, ctx.organization.id), eq(notification.id, id)));
  if (!row) return; // erased since
  const pending = await ctx.tx.select().from(notificationDelivery)
    .where(and(eq(notificationDelivery.organizationId, ctx.organization.id), eq(notificationDelivery.notificationId, id), eq(notificationDelivery.state, 'pending')));
  if (pending.length === 0) return; // delivered by an earlier attempt
  const demo = await isDemoOrganization(ctx);
  const userId = row.userId ?? (row.personId ? await linkedUserOf(ctx, row.personId) : null);
  for (const delivery of pending) {
    let state: DeliveryState;
    const adapter = channelAdapter(delivery.channel);
    if (demo) {
      state = 'refused_demo';
    }
    else if (!adapter || userId === null) {
      state = 'not_available';
    }
    else {
      await adapter.deliver({ organizationId: ctx.organization.id, notificationId: id, userId, noticeKey: CHANNEL_NOTICE_KEY, link: notificationRoute(id) });
      state = 'delivered';
    }
    await ctx.tx.update(notificationDelivery).set({ state, settledAt: ctx.clock.now() }).where(eq(notificationDelivery.id, delivery.id));
  }
}

/** The subscriber that delivers a Notification's external channels; registered from the composition file. */
export const deliverySubscriber: Subscriber<{ notificationId: Id }> = { name: 'notifications.deliver', handle: deliver };
