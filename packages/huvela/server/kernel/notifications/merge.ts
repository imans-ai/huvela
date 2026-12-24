/**
 * How a merge of two Persons moves the Person ids the notifications module stores: the recipient
 * and the subject anchor of a Notification, so the survivor's list shows both histories. The
 * recipient key is the duplicate check's memory of what was already sent and stays as written.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import type { MergeRepoint } from '../people-port';
import { notification } from './schema';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const organization = eq(notification.organizationId, ctx.organization.id);
  await ctx.tx.update(notification).set({ recipientPersonId: input.to }).where(and(organization, eq(notification.recipientPersonId, input.from)));
  await ctx.tx.update(notification).set({ personId: input.to }).where(and(organization, eq(notification.personId, input.from)));
  await ctx.tx.update(notification).set({ subjectId: input.to }).where(and(organization, sql`${notification.subjectKind} = 'person'`, eq(notification.subjectId, input.from)));
}

export const notificationsMergeRepoint: MergeRepoint = { module: 'notifications', moves: [notification.recipientPersonId, notification.personId], repoint };
