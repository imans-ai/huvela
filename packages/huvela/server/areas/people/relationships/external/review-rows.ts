/**
 * The `people_classification_review` rows as the group's commands, due work and worklist need
 * them: found (and locked) within the Organization, the latest of a relationship, and the SQL
 * condition "due" over a column of relationship ids.
 */
import { type SQL, and, desc, eq, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { notFound } from './errors';
import { peopleClassificationReview } from './schema';

export type ReviewRow = typeof peopleClassificationReview.$inferSelect;

export async function findReview(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ReviewRow> {
  const query = ctx.tx.select().from(peopleClassificationReview)
    .where(and(eq(peopleClassificationReview.organizationId, ctx.organization.id), eq(peopleClassificationReview.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('classification_review');
  return row;
}

/** The most recent review of a relationship (open or concluded), or `null`. */
export async function latestReview(ctx: OperationContext, relationshipId: Id): Promise<ReviewRow | null> {
  const [row] = await ctx.tx.select().from(peopleClassificationReview)
    .where(and(eq(peopleClassificationReview.organizationId, ctx.organization.id), eq(peopleClassificationReview.relationshipId, relationshipId)))
    .orderBy(desc(peopleClassificationReview.createdAt), desc(peopleClassificationReview.id))
    .limit(1);
  return row ?? null;
}

/** Changes a review and raises its version, for `If-Match`. */
export async function updateReview(ctx: CommandContext, row: ReviewRow, values: Partial<typeof peopleClassificationReview.$inferInsert>): Promise<ReviewRow> {
  const [updated] = await ctx.tx.update(peopleClassificationReview).set({ ...values, version: row.version + 1 })
    .where(and(eq(peopleClassificationReview.organizationId, ctx.organization.id), eq(peopleClassificationReview.id, row.id)))
    .returning();
  return updated!;
}

/**
 * "A review is due" for the relationship in `relationship` on `today` (the read-time twin of
 * `domain/classification.ts` `reviewDue`): no review at all, an open one, or a latest concluded one
 * whose next review date falls within the lead time.
 */
export function reviewDueCondition(ctx: OperationContext, relationship: AnyPgColumn, today: LocalDate, leadDays: number): SQL {
  const until = LocalDate.addDays(today, leadDays);
  return sql`coalesce((
    select "review"."state" = 'open' or "review"."next_review_on" <= ${until}
    from ${peopleClassificationReview} as "review"
    where "review"."organization_id" = ${ctx.organization.id} and "review"."relationship_id" = ${relationship}
    order by "review"."created_at" desc, "review"."id" desc limit 1
  ), true)`;
}
