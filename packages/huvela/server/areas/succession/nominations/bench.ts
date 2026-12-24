import { and, eq, ne } from 'drizzle-orm';
import type { GrantScope } from '../../../kernel/access';
import { catalogItems } from '../../../kernel/catalog';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type Lens, actor, covering, log, scope } from '../access';
import { readiness } from '../catalogs';
import { beforeDisposal, nominationClock, nominationKind } from '../retention';
import { successionNomination as n } from './schema';

export { nominationKind } from '../retention';

export async function bench(ctx: OperationContext, access: Lens, planId: Id, grants: readonly GrantScope[], incumbents: readonly Id[], disclosure?: Parameters<typeof log>[5]) {
  const rows = await ctx.tx.select().from(n).where(and(scope(ctx, n), eq(n.planId, planId),
    access.personId ? ne(n.personId, access.personId) : undefined));
  const catalog = (await catalogItems(ctx, { kind: readiness.key, on: access.today })).items;
  const ordered = new Map(catalog.map((item, index) => [item.code, index]));
  rows.sort((a, b) => (ordered.get(a.readiness) ?? Infinity) - (ordered.get(b.readiness) ?? Infinity) || a.id.localeCompare(b.id));
  const visible = await Promise.all(rows.map(async (row) => {
    if (!await beforeDisposal(ctx, nominationClock, row.id, access.today)) return null;
    const current = ordered.has(row.readiness);
    const metadata = { state: row.state, readiness: row.readiness, readinessRetired: !current,
      readyNow: row.state === 'confirmed' && current && row.readiness === 'ready_now' && row.reviewBy >= access.today };
    const subject = await people(ctx).employment(ctx, { relationshipId: row.relationshipId });
    const [grant] = subject ? await covering(ctx, access, [], [subject], [...grants]) : [];
    if (!grant || incumbents.includes(row.personId)) return { ...metadata, name: null, id: null };
    const names = await people(ctx).displayNames(ctx, { personIds: [row.personId], purpose: 'everyday' });
    await log(ctx, nominationKind, row.id, grant, [row.personId], disclosure);
    return { ...metadata, id: row.id, name: names.get(row.personId) ?? null, version: row.version,
      justification: row.justification, emergencyCover: row.emergencyCover, reviewBy: row.reviewBy, contextChanged: row.contextChanged,
      proposedByViewer: row.proposedBy === actor(ctx) };
  }));
  return visible.filter(row => row !== null);
}
