import { and, eq, gte, lt, lte, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { exemptFromAudit, recordAuditEvent } from '../../../kernel/audit';
import { belowMinimum } from '../../../kernel/disclosure';
import { type CommandContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { foldSearchText, search } from '../../../kernel/nav';
import { people } from '../../../kernel/people-port';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { noPermission } from '../desk/errors';
import { servicesToday } from './kinds';
import { servicesSearchMiss as misses } from './schema';

export const searchMissKind = defineSubjectKind('service_search_miss');
export const searchMissPurge = defineWorkKind('services.searchMissPurge', z.object({ id: Id.schema, on: LocalDate.schema }));
const RETENTION_DAYS = 90;

async function rememberMiss(ctx: CommandContext, term: string) {
  const organizationId = ctx.organization.id;
  const on = servicesToday(ctx);
  const [row] = await ctx.tx.insert(misses).values({ organizationId, term, on, count: 1 })
    .onConflictDoUpdate({ target: [misses.organizationId, misses.on, misses.term], set: { count: sql`${misses.count} + 1` } })
    .returning({ id: misses.id });
  if (!row) return;
  const subject = { kind: searchMissKind, id: row.id };
  await recordAuditEvent(ctx, { action: 'services.search_miss.counted', subject, changes: [{ table: misses, id: row.id, fields: [misses.count] }] });
  await schedule(ctx, searchMissPurge, { subject, key: row.id, due: { date: LocalDate.addDays(on, RETENTION_DAYS), timeZone: TimeZone.utc }, payload: { id: row.id, on } });
}

// Only an explicit catalogue submission can increment the miss counter.
export const catalogSearch = defineCommand('services.catalogSearch', async (ctx, { text }: { text: string }) => {
  if (!ctx.can('huvela.self.use')) throw noPermission('huvela.self.use');
  const result = await search(ctx, { text });
  const term = foldSearchText(result.text).replace(/\s+/g, ' ');
  if (!result.groups.length && /^[\p{L}]{2,}(?: [\p{L}]+)*$/u.test(term) && [...term].length <= 40
    && !(await people(ctx).search(ctx, { text: result.text, on: servicesToday(ctx), limit: 1 })).length
    && !(term !== result.text && (await people(ctx).search(ctx, { text: term, on: servicesToday(ctx), limit: 1 })).length)) {
    await rememberMiss(ctx, term);
  }
  else exemptFromAudit(ctx, { reason: 'search did not change stored miss counters' });
  return result;
});

export async function purgeSearchMiss(ctx: CommandContext, { id, on }: { id: Id; on: LocalDate }) {
  const [row] = await ctx.tx.delete(misses).where(and(eq(misses.organizationId, ctx.organization.id), eq(misses.id, id),
    eq(misses.on, on), lte(misses.on, LocalDate.addDays(servicesToday(ctx), -RETENTION_DAYS)),
  )).returning({ id: misses.id });
  if (row) await recordAuditEvent(ctx, { action: 'services.search_miss.purged', subject: { kind: searchMissKind, id },
    changes: [{ table: misses, id, fields: [misses.on] }] });
}

export const recentSearchMisses = defineQuery('services.recentSearchMisses', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can('huvela.services.report')) throw noPermission('huvela.services.report');
  const counts = await ctx.tx.select({ term: misses.term, count: sum(misses.count) }).from(misses).where(and(
    eq(misses.organizationId, ctx.organization.id), gte(misses.on, LocalDate.addDays(servicesToday(ctx), 1 - RETENTION_DAYS)),
    lt(misses.on, LocalDate.addDays(servicesToday(ctx), 1)),
  )).groupBy(misses.term);
  return counts.map(({ term, count }) => ({ term, count: Number(count) }))
    .filter(({ count }) => !belowMinimum(count, 3)).sort((a, b) => b.count - a.count || a.term.localeCompare(b.term)).slice(0, 20);
});
