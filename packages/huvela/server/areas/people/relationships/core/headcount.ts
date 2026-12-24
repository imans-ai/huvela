/**
 * The headcount trend: how many Employment Relationships were active at each month end over the
 * last months, for HR's Home card.
 *
 * Counted over the status Timeline through the projected dates it keeps in step (`activeOn`):
 * confirmed, started on or before the day and not ended before it, so a future-dated hire or end
 * counts from its effective date, a person on leave counts, and a draft or a cancelled
 * relationship never does. Only relationships in the viewer's population for
 * `huvela.people.manage` (the card's Permission) are counted: one outside it is neither returned
 * nor counted. The current month is counted on today, since its end has not come.
 */
import { and, eq, sql } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import { relationshipPopulation } from './access';
import { type HeadcountDay, headcountDays } from './domain/headcount';
import { relationshipToday } from './kinds';
import { activeOn } from './reads';
import { peopleRelationship } from './schema';

/** One point of the trend. */
export interface HeadcountPoint extends HeadcountDay {
  /** Active relationships on `on`. */
  readonly active: number;
}

export interface HeadcountTrend {
  readonly points: readonly HeadcountPoint[];
  /** The day the last point is counted on (today). */
  readonly today: string;
}

const MONTHS = 12;

/** Active relationships at each month end of the last twelve months (the current month at today), oldest first. */
export const headcountByMonth = defineQuery('people.headcountByMonth', async (ctx: OperationContext, _input: Record<string, never>): Promise<HeadcountTrend> => {
  const today = relationshipToday(ctx);
  const days = headcountDays(today, MONTHS);
  const reach = await relationshipPopulation(ctx, 'huvela.people.manage');
  const counts = days.map((day, index) => sql<number>`count(*) filter (where ${activeOn(ctx, { date: day.on, column: peopleRelationship.id })})`.mapWith(Number).as(`m${index}`));
  const [row] = await ctx.tx.select(Object.fromEntries(counts.map((count, index) => [`m${index}`, count])))
    .from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.recordState, 'confirmed'), reach));
  const values = (row ?? {}) as Readonly<Record<string, number | undefined>>;
  return { today, points: days.map((day, index) => ({ ...day, active: values[`m${index}`] ?? 0 })) };
});
