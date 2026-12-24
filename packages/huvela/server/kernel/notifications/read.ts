/**
 * Reading Notifications: the current person's list, one Notification opened, marking read, and the
 * items of the Host's bell.
 *
 * - A person sees the rows for their Host User and the rows for the Person they are linked to now;
 *   a row for a Person follows the link, so a user unlinked from the Person no longer sees it.
 * - Access is checked again on every read: when a type names the Host Permission its subject
 *   needs, the recipient must still hold it and, when the subject is about a Person, the Person
 *   must still be inside one of the recipient's populations. Otherwise the row reads as withdrawn:
 *   no title, parameters, subject or link, only that something is no longer available.
 * - Reading a Notification only marks it read; it completes no work (that is the Inbox).
 */
import { type SQL, and, count, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { AppActivityItem } from '@imans/app-kit/server';
import { linkedPersonOf, population } from '../access';
import { exemptFromAudit } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import type { Id } from '../ids';
import type { Instant } from '../time';
import type { ExternalChannel } from './domain/channels';
import { notificationRoute } from './delivery';
import { notFound, noPermission } from './errors';
import { type NotificationType, notificationType, notificationTypes } from './ports';
import { type ContactDecision, type DeliveryState, type ParamValue, notification, notificationDelivery } from './schema';

/** The copy a withdrawn Notification shows instead of its own. */
export const WITHDRAWN = {
  labelKey: 'huvela.notifications.withdrawn.label',
  titleKey: 'huvela.notifications.withdrawn.title',
  bodyKey: 'huvela.notifications.withdrawn.body',
} as const;

export interface NotificationView {
  readonly id: Id;
  /** The type's key; `null` when withdrawn. */
  readonly type: string | null;
  readonly labelKey: string;
  readonly titleKey: string;
  readonly bodyKey: string | null;
  readonly params: Readonly<Record<string, ParamValue>>;
  /** Where it leads in Huvela; `null` when it only informs, or when withdrawn. */
  readonly link: string | null;
  readonly occurredAt: Instant;
  readonly read: boolean;
  readonly mandatory: boolean;
  /** The recipient may no longer see what it was about. */
  readonly withdrawn: boolean;
  /** The external channels and how each went. */
  readonly deliveries: readonly { readonly channel: ExternalChannel; readonly state: DeliveryState }[];
  /** How many events a batched row stands for; 1 otherwise. */
  readonly count: number;
  /**
   * What the Contact Window said for the external channels when it was emitted (`from`: when a
   * held delivery may go); `null` with no external channel, or when withdrawn. Shown, not yet
   * enforced: the holding is built with the first external channel.
   */
  readonly contact: { readonly decision: ContactDecision; readonly from: Instant | null } | null;
}

export interface NotificationList {
  readonly items: readonly NotificationView[];
  /** Unread Notifications in the whole list, not only in this page. */
  readonly unread: number;
}

const DEFAULT_LIMIT = 50;
const LONGEST_LIST = 200;
const LONGEST_FEED = 50;

interface Viewer {
  readonly userId: string;
  readonly personId: Id | null;
}

async function viewerOf(ctx: OperationContext): Promise<Viewer> {
  const userId = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? null;
  if (userId === null) throw noPermission('huvela.self.use');
  return { userId, personId: await linkedPersonOf(ctx) };
}

/** The rows of the viewer, shown in the app. */
function mine(viewer: Viewer): SQL {
  const forUser = eq(notification.recipientUserId, viewer.userId);
  const forPerson = viewer.personId === null ? undefined : eq(notification.recipientPersonId, viewer.personId);
  return and(eq(notification.inApp, true), forPerson ? or(forUser, forPerson) : forUser)!;
}

/** Whether the viewer may still see a row's subject: one case per type that names a Permission. */
async function stillVisible(ctx: OperationContext): Promise<SQL<boolean>> {
  const subject = { person: notification.personId, relationship: notification.employmentRelationshipId, legalEntity: notification.legalEntityId };
  const byCapability = new Map<string, SQL>();
  const cases: SQL[] = [];
  for (const type of notificationTypes()) {
    if (!type.capability) continue;
    let reach = byCapability.get(type.capability);
    if (!reach) {
      reach = sql`false`;
      if (ctx.can(type.capability)) {
        try {
          reach = sql`(${notification.personId} is null or ${await population(ctx, { capability: type.capability, subject })})`;
        }
        catch (error) {
          // No population can be built (no people port yet): nothing about a Person is shown.
          if (!HuvelaError.is(error)) throw error;
          reach = sql`${notification.personId} is null`;
        }
      }
      byCapability.set(type.capability, reach);
    }
    cases.push(sql`when ${notification.type} = ${type.key} then ${reach}`);
  }
  return cases.length === 0 ? sql<boolean>`true` : sql<boolean>`(case ${sql.join(cases, sql` `)} else true end)`;
}

type Row = typeof notification.$inferSelect & { visible: boolean };

async function rowsOf(ctx: OperationContext, viewer: Viewer, filter: { unread?: boolean; id?: Id; limit: number }): Promise<Row[]> {
  const visible = await stillVisible(ctx);
  const rows = await ctx.tx.select({ row: notification, visible: visible.mapWith(Boolean) }).from(notification)
    .where(and(
      eq(notification.organizationId, ctx.organization.id),
      mine(viewer),
      filter.unread ? isNull(notification.readAt) : undefined,
      filter.id ? eq(notification.id, filter.id) : undefined,
    ))
    .orderBy(desc(notification.occurredAt), desc(notification.id))
    .limit(filter.limit);
  return rows.map(({ row, visible: shown }) => ({ ...row, visible: shown }));
}

async function deliveriesOf(ctx: OperationContext, ids: readonly Id[]): Promise<Map<Id, NotificationView['deliveries'][number][]>> {
  const map = new Map<Id, NotificationView['deliveries'][number][]>();
  if (ids.length === 0) return map;
  const rows = await ctx.tx.select({ id: notificationDelivery.notificationId, channel: notificationDelivery.channel, state: notificationDelivery.state })
    .from(notificationDelivery)
    .where(and(eq(notificationDelivery.organizationId, ctx.organization.id), inArray(notificationDelivery.notificationId, [...ids])));
  for (const row of rows) map.set(row.id, [...(map.get(row.id) ?? []), { channel: row.channel, state: row.state }]);
  return map;
}

/** The type a row may be shown under: registered, and still visible to the viewer. */
function shownType(row: Row): NotificationType | null {
  const type = notificationType(row.type);
  return type && row.visible ? type : null;
}

function viewOf(row: Row, deliveries: NotificationView['deliveries']): NotificationView {
  const type = shownType(row);
  const base = { id: row.id, occurredAt: row.occurredAt, read: row.readAt !== null, mandatory: notificationType(row.type)?.mandatory ?? false, count: row.batchCount };
  if (!type) return { ...base, type: null, ...WITHDRAWN, params: {}, link: null, withdrawn: true, deliveries: [], contact: null };
  return {
    ...base,
    type: type.key,
    labelKey: type.labelKey,
    titleKey: type.titleKey,
    bodyKey: type.bodyKey ?? null,
    params: row.params,
    link: type.link?.({ subject: { kind: row.subjectKind, id: row.subjectId }, params: row.params }) ?? null,
    withdrawn: false,
    deliveries,
    contact: row.contact === null ? null : { decision: row.contact, from: row.contactFrom },
  };
}

async function unreadOf(ctx: OperationContext, viewer: Viewer): Promise<number> {
  const [row] = await ctx.tx.select({ unread: count() }).from(notification)
    .where(and(eq(notification.organizationId, ctx.organization.id), mine(viewer), isNull(notification.readAt)));
  return Number(row?.unread ?? 0);
}

/** The current person's Notifications, newest first (50 by default), with the unread count. */
export const myNotifications = defineQuery('notifications.mine', async (ctx, input: { limit?: number; unread?: boolean }): Promise<NotificationList> => {
  const viewer = await viewerOf(ctx);
  const limit = Math.min(Math.max(input.limit ?? DEFAULT_LIMIT, 1), LONGEST_LIST);
  const rows = await rowsOf(ctx, viewer, { unread: input.unread ?? false, limit });
  const deliveries = await deliveriesOf(ctx, rows.map(row => row.id));
  return { items: rows.map(row => viewOf(row, deliveries.get(row.id) ?? [])), unread: await unreadOf(ctx, viewer) };
});

/** Opens one of the current person's Notifications and marks it read; another person's is not found. */
export const openNotification = defineCommand('notifications.open', async (ctx, input: { id: Id }): Promise<NotificationView> => {
  // A read mark is the person's own bookkeeping, not a business action.
  exemptFromAudit(ctx, { reason: 'notification read mark' });
  const viewer = await viewerOf(ctx);
  const [row] = await rowsOf(ctx, viewer, { id: input.id, limit: 1 });
  if (!row) throw notFound('notification');
  const readAt = row.readAt ?? ctx.clock.now();
  if (row.readAt === null) await ctx.tx.update(notification).set({ readAt }).where(eq(notification.id, row.id));
  const deliveries = await deliveriesOf(ctx, [row.id]);
  return viewOf({ ...row, readAt }, deliveries.get(row.id) ?? []);
});

/** Marks the current person's Notifications read: the ones named, or all of them. Answers the unread count. */
export const markNotificationsRead = defineCommand('notifications.markRead', async (ctx, input: { ids?: readonly Id[] | null }): Promise<{ unread: number }> => {
  exemptFromAudit(ctx, { reason: 'notification read marks' });
  const viewer = await viewerOf(ctx);
  const ids = input.ids ? [...new Set(input.ids)] : null;
  const where = and(eq(notification.organizationId, ctx.organization.id), mine(viewer), isNull(notification.readAt), ids ? inArray(notification.id, ids) : undefined);
  if (ids) {
    const [found] = await ctx.tx.select({ count: count() }).from(notification)
      .where(and(eq(notification.organizationId, ctx.organization.id), mine(viewer), inArray(notification.id, ids)));
    if (Number(found?.count ?? 0) !== ids.length) throw notFound('notification');
  }
  if (ids === null || ids.length > 0) await ctx.tx.update(notification).set({ readAt: ctx.clock.now() }).where(where);
  return { unread: await unreadOf(ctx, viewer) };
});

/**
 * The items of the Host's bell for the current user: unread, still visible, newest first, at most
 * `limit` (and never more than 50). Ids are stable (`huvela:notification:<id>`); titles are copy
 * keys. A sensitive type shows its name only, with no parameters. Each item opens the Notification
 * in Huvela, which marks it read there and takes it off the bell.
 */
export const activityFeed = defineQuery('notifications.activity', async (ctx, input: { limit: number }): Promise<AppActivityItem[]> => {
  const viewer = await viewerOf(ctx);
  const limit = Math.min(Math.max(Math.floor(input.limit), 0), LONGEST_FEED);
  if (limit === 0) return [];
  const rows = await rowsOf(ctx, viewer, { unread: true, limit: LONGEST_FEED });
  const items: AppActivityItem[] = [];
  for (const row of rows) {
    const type = shownType(row);
    if (!type) continue; // withdrawn: the bell is on every screen, so it says nothing at all
    const sensitive = type.sensitivity === 'sensitive';
    items.push({
      id: `huvela:notification:${row.id}`,
      titleKey: sensitive ? type.labelKey : type.titleKey,
      ...(!sensitive && type.bodyKey ? { descriptionKey: type.bodyKey } : {}),
      ...(!sensitive && Object.keys(row.params).length > 0 ? { params: { ...row.params } } : {}),
      at: row.occurredAt,
      to: notificationRoute(row.id),
    });
    if (items.length === limit) break;
  }
  return items;
});

/** Marks rows read at an instant, for this module's demo seed (its history has read Notifications). */
export async function markReadAt(ctx: CommandContext, ids: readonly Id[], at: Instant): Promise<void> {
  if (ids.length === 0) return;
  await ctx.tx.update(notification).set({ readAt: at })
    .where(and(eq(notification.organizationId, ctx.organization.id), inArray(notification.id, [...ids])));
}
