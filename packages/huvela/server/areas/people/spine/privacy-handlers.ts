/**
 * What the spine holds about a Person, for an access request (export), and how its rows leave:
 * with the personnel record at disposal (the relationship core's erase handler calls `eraseSpine`
 * for the Legal Entity it disposes of; ADR 0162: "the spine rows are deleted with the record", no
 * token remains), and at once when the Person objects to workforce statistics.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { peopleRelationship } from '../relationships/core/schema';
import { deleteSpine } from './derive';
import { peopleSpine, peopleSpineAllocation } from './schema';

const without = (row: object, keys: readonly string[]) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));

async function relationshipIds(ctx: OperationContext, personId: Id, legalEntityId?: Id): Promise<Id[]> {
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.personId, personId),
      ...(legalEntityId ? [eq(peopleRelationship.legalEntityId, legalEntityId)] : []),
    ));
  return rows.map(row => row.id);
}

/** The spine and Cost Allocation rows of the Person's relationships. */
export async function exportSpine(ctx: OperationContext, personId: Id) {
  const ids = await relationshipIds(ctx, personId);
  if (ids.length === 0) return [];
  const of = ctx.organization.id;
  const spine = await ctx.tx.select().from(peopleSpine)
    .where(and(eq(peopleSpine.organizationId, of), inArray(peopleSpine.relationshipId, ids)))
    .orderBy(asc(peopleSpine.validFrom));
  const shares = await ctx.tx.select().from(peopleSpineAllocation)
    .where(and(eq(peopleSpineAllocation.organizationId, of), inArray(peopleSpineAllocation.relationshipId, ids)))
    .orderBy(asc(peopleSpineAllocation.validFrom));
  return ids.map(id => ({
    relationshipId: id,
    intervals: spine.filter(row => row.relationshipId === id).map(row => without(row, ['organizationId'])),
    costAllocation: shares.filter(row => row.relationshipId === id).map(row => without(row, ['organizationId'])),
  }));
}

/** Deletes the spine rows of the Person's relationships with one Legal Entity. */
export async function eraseSpine(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await deleteSpine(ctx, await relationshipIds(ctx, personId, scope.legalEntityId));
}

/** The Person objected to workforce statistics: their rows leave now, and no rebuild writes them again. */
export async function objectToSpine(ctx: OperationContext, personId: Id): Promise<void> {
  await deleteSpine(ctx, await relationshipIds(ctx, personId));
}
