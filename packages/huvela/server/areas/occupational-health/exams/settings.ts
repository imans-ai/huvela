import { asc } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery } from '../../../kernel/http';
import { protocol } from './schema';
import { CONFIGURE, requirePermission, tenant } from './store';

export const monitoringProtocols = defineQuery('occupational-health.monitoringProtocols', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, CONFIGURE);
  const rows = await ctx.tx.select().from(protocol).where(tenant(ctx, protocol)).orderBy(asc(protocol.procedure), asc(protocol.id));
  const items = [];
  for (const row of rows) {
    try {
      await authorize(ctx, { capability: CONFIGURE, subject: { personId: null, legalEntityId: row.legalEntityId }, classes: [] });
      items.push({ id: row.id, procedure: row.procedure, months: row.months, purposes: row.purposes });
    }
    catch (error) {
      if (!(error instanceof HuvelaError) || error.code !== 'no_access') throw error;
    }
  }
  return { items };
});
