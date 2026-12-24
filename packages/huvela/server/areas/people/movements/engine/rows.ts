/**
 * The `people_movement` row as the engine's commands need it (the table is the relationship
 * core's): found and locked within the Organization, changed with its version raised, and the
 * relationship it is about as the Movement core's subject.
 */
import { and, eq } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import type { TimeZone } from '../../../../kernel/time';
import type { MovementRow, MovementSubject } from '../../relationships/core/movements';
import { type RelationshipRow, findRelationship } from '../../relationships/core/rows';
import { peopleMovement } from '../../relationships/core/schema';
import { movementNotFound } from './errors';

export type { MovementRow } from '../../relationships/core/movements';

/** The Movement, or `not_found`. With `lock`, the row is locked until the command commits. */
export async function findMovement(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<MovementRow> {
  const query = ctx.tx.select().from(peopleMovement)
    .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw movementNotFound();
  return row;
}

/** Changes a Movement that is not applied (the trigger refuses anything else) and raises its version, for `If-Match`. */
export async function updateMovement(ctx: CommandContext, row: MovementRow, values: Partial<typeof peopleMovement.$inferInsert>): Promise<MovementRow> {
  const [updated] = await ctx.tx.update(peopleMovement).set({ ...values, version: row.version + 1 })
    .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.id, row.id)))
    .returning();
  return updated!;
}

/** The relationship of a Movement and the subject the Movement core validates and applies against. */
export async function subjectOf(ctx: OperationContext, relationshipId: Id, options: { lock?: boolean } = {}): Promise<{ relationship: RelationshipRow; subject: MovementSubject; timeZone: TimeZone }> {
  const relationship = await findRelationship(ctx, relationshipId, options);
  const entity = await getLegalEntity(ctx, { id: relationship.legalEntityId });
  return {
    relationship,
    subject: { id: relationship.id, personId: relationship.personId, legalEntityId: relationship.legalEntityId, country: entity.country, kind: relationship.kind },
    timeZone: entity.timeZone,
  };
}

/** The audit subject of a Movement, anchored to its Person, relationship and Legal Entity. */
export const auditSubject = (movementId: Id, subject: MovementSubject, kind: string) => ({
  kind,
  id: movementId,
  personId: subject.personId,
  legalEntityId: subject.legalEntityId,
  employmentRelationshipId: subject.id,
});
