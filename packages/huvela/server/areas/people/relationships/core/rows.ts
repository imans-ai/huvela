/**
 * The `people_relationship` row as the group's commands need it: found (and locked) within the
 * Organization, and its version raised by every change.
 */
import { and, eq } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { notFound } from './errors';
import { peopleRelationship } from './schema';

export type RelationshipRow = typeof peopleRelationship.$inferSelect;

/** The relationship, or `not_found`. With `lock`, the row is locked until the command commits. */
export async function findRelationship(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<RelationshipRow> {
  const query = ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('employment_relationship');
  return row;
}

/** Changes the row and raises its version, for `If-Match`. */
export async function updateRelationship(ctx: CommandContext, row: RelationshipRow, values: Partial<typeof peopleRelationship.$inferInsert>): Promise<RelationshipRow> {
  const [updated] = await ctx.tx.update(peopleRelationship).set({ ...values, version: row.version + 1 })
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, row.id)))
    .returning();
  return updated!;
}
