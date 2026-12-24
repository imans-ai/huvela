/**
 * Data versions: one counter per Organization and registered source. The owner of a Fact Source, a
 * Dimension Source or the Population Spine raises it in the command that writes the facts
 * (`bumpDataVersion`), in the same transaction, so the result cache never serves an evaluation read
 * before that write once it commits. A source nobody wrote yet is at version 0.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { type CommandContext, type OperationContext, defineQuery } from '../http';
import { analyticsDataVersion } from './schema';

/** The current version of each source, 0 for a source nobody wrote. */
export async function versionsOf(ctx: OperationContext, sources: readonly string[]): Promise<Record<string, number>> {
  const unique = [...new Set(sources)].sort();
  const out: Record<string, number> = Object.fromEntries(unique.map(source => [source, 0]));
  if (unique.length === 0) return out;
  const rows = await ctx.tx.select({ source: analyticsDataVersion.source, version: analyticsDataVersion.version })
    .from(analyticsDataVersion)
    .where(and(eq(analyticsDataVersion.organizationId, ctx.organization.id), inArray(analyticsDataVersion.source, unique)));
  for (const row of rows) out[row.source] = row.version;
  return out;
}

/** The data version of each named source (`dataVersion` of the entry point). */
export const dataVersion = defineQuery('analytics.dataVersion', async (ctx, input: { sources: readonly string[] }): Promise<Record<string, number>> =>
  versionsOf(ctx, input.sources),
);

/**
 * Raises the data version of each named source, inside the owner's command that wrote its facts.
 * It records no audit event: the owner's command records its own.
 */
export async function bumpDataVersion(ctx: CommandContext, input: { sources: readonly string[] }): Promise<void> {
  const now = ctx.clock.now();
  for (const source of [...new Set(input.sources)].sort()) {
    await ctx.tx.insert(analyticsDataVersion)
      .values({ organizationId: ctx.organization.id, source, version: 1, changedAt: now })
      .onConflictDoUpdate({
        target: [analyticsDataVersion.organizationId, analyticsDataVersion.source],
        set: { version: sql`${analyticsDataVersion.version} + 1`, changedAt: now },
      });
  }
}
