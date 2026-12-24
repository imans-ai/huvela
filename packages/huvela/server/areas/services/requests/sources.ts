import { and, asc, desc, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { InboxSource } from '../../../kernel/inbox';
import { defineForYouSource } from '../../../kernel/nav';
import { SERVICES_FOR_ME } from '../offer/kinds';
import { requesterReach } from './keys';
import { HANDLING_KEY, myRequestPage } from './kinds';
import { servicesRequest } from './schema';

async function waiting(ctx: OperationContext, newestFirst = false) {
  const me = await linkedPersonOf(ctx);
  if (!me) return [];
  const rows = await ctx.tx.select().from(servicesRequest).where(and(
    eq(servicesRequest.organizationId, ctx.organization.id), eq(servicesRequest.requesterPersonId, me), eq(servicesRequest.state, 'waiting_requester'),
  )).orderBy(newestFirst ? desc(servicesRequest.updatedAt) : asc(servicesRequest.updatedAt), asc(servicesRequest.id));
  const reach = await requesterReach(ctx, rows);
  return rows.filter(row => reach.has(row.id));
}

const key = 'services.waiting_requester';
const titleKey = `${HANDLING_KEY}.waiting`;

export const requesterInboxSource: InboxSource = {
  key, kind: 'work', permission: SERVICES_FOR_ME,
  pending: async ctx => (await waiting(ctx)).map(row => ({
    id: row.id, titleKey, params: { protocol: row.protocol }, since: row.updatedAt, link: myRequestPage(row.id), version: row.version,
  })),
  count: async ctx => ({ total: (await waiting(ctx)).length, overdue: 0 }),
};

const forYouItems = defineQuery('services.waitingForYou', async (ctx, _input: Record<string, never>) => (await waiting(ctx, true)).slice(0, 3).map(row => ({
  title: { key: titleKey, params: { protocol: row.protocol } }, href: myRequestPage(row.id),
})));

export const requesterForYouSource = defineForYouSource({ key, permission: SERVICES_FOR_ME, items: ctx => forYouItems(ctx, {}) });
