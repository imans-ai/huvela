import { sql } from 'drizzle-orm';
import { defineQuery } from './operations';

/**
 * Proves a Host mounted the layer, the database answers inside a transaction and the request
 * context carries the Organization of the session.
 */
export const health = defineQuery('http.health', async (ctx) => {
  await ctx.tx.execute(sql`select 1`);
  return { ok: true as const, organizationId: ctx.organization.id };
});
