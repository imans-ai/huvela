import { sql } from 'drizzle-orm';
import type { CommandContext } from '../http';
import { type NumberSeries, type ScopeValues, formatNumber, scopeKey } from './domain/series';
import { numberSeries } from './schema';

/**
 * The next number of `series` in the scope `values`, written in the series' format.
 *
 * One upsert allocates it: the first call of a scope inserts the row at `start`; later calls
 * increment it. The row stays locked until the command's transaction ends, so concurrent callers
 * wait for each other and never get the same number. A rolled-back command gives its number back;
 * the series promises no duplicates, not the absence of gaps.
 */
export async function nextNumber<S extends string>(ctx: CommandContext, series: NumberSeries<S>, values: ScopeValues<S>): Promise<string> {
  const scope = scopeKey(series, values);
  const [row] = await ctx.tx.insert(numberSeries)
    .values({ organizationId: ctx.organization.id, series: series.code, scope, lastValue: series.start })
    .onConflictDoUpdate({
      target: [numberSeries.organizationId, numberSeries.series, numberSeries.scope],
      set: { lastValue: sql`${numberSeries.lastValue} + 1` },
    })
    .returning({ value: numberSeries.lastValue });
  return formatNumber(series, values, row!.value);
}

/**
 * Makes `series` continue above `atLeast` in the scope `values`: the next number given out is
 * greater than it. A number typed or imported by hand (a Registration Number that already existed)
 * is never handed out again by the series. Lowering a series is impossible; a value at or below
 * the last number given out changes nothing.
 */
export async function raiseNumberSeries<S extends string>(ctx: CommandContext, series: NumberSeries<S>, values: ScopeValues<S>, atLeast: number): Promise<void> {
  if (!Number.isSafeInteger(atLeast) || atLeast < 0) throw new TypeError(`Number series ${series.code} is raised to a whole number`);
  const scope = scopeKey(series, values);
  await ctx.tx.insert(numberSeries)
    // A scope with no row yet starts where the series starts, whatever was typed below it.
    .values({ organizationId: ctx.organization.id, series: series.code, scope, lastValue: Math.max(atLeast, series.start - 1) })
    .onConflictDoUpdate({
      target: [numberSeries.organizationId, numberSeries.series, numberSeries.scope],
      set: { lastValue: sql`greatest(${numberSeries.lastValue}, ${atLeast})` },
    });
}
