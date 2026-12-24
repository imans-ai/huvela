/**
 * What the group holds about a Person, for an access request (export), and how it is disposed of
 * (erase, called only by the privacy module's disposal path, inside it, for one Legal Entity's
 * record). The relationship row stays as a tombstone without its personal values, so references
 * from filings and other areas hold.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ErasureScope } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { peopleContractTerms, peopleMovement, peopleRelationship, peopleRelationshipStatus } from './schema';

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

/** Every relationship of the Person with its status and contract-terms rows (superseded ones too) and its Movements. */
export async function exportPersonnelRecord(ctx: OperationContext, personId: Id) {
  const ids = await relationshipIds(ctx, personId);
  if (ids.length === 0) return [];
  const of = ctx.organization.id;
  const relationships = await ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, of), inArray(peopleRelationship.id, ids)))
    .orderBy(asc(peopleRelationship.startDate));
  const status = await ctx.tx.select().from(peopleRelationshipStatus)
    .where(and(eq(peopleRelationshipStatus.organizationId, of), inArray(peopleRelationshipStatus.subjectId, ids)))
    .orderBy(asc(peopleRelationshipStatus.recordedAt));
  const terms = await ctx.tx.select().from(peopleContractTerms)
    .where(and(eq(peopleContractTerms.organizationId, of), inArray(peopleContractTerms.subjectId, ids)))
    .orderBy(asc(peopleContractTerms.recordedAt));
  const movements = await ctx.tx.select().from(peopleMovement)
    .where(and(eq(peopleMovement.organizationId, of), inArray(peopleMovement.relationshipId, ids)))
    .orderBy(asc(peopleMovement.createdAt));
  return relationships.map(relationship => ({
    ...without(relationship, ['organizationId']),
    status: status.filter(row => row.subjectId === relationship.id).map(row => without(row, ['organizationId'])),
    contractTerms: terms.filter(row => row.subjectId === relationship.id).map(row => without(row, ['organizationId'])),
    movements: movements.filter(row => row.relationshipId === relationship.id).map(row => without(row, ['organizationId', 'requestedBy'])),
  }));
}

/** Deletes the facts of the Person's relationships with one Legal Entity and keeps each relationship as a tombstone. */
export async function erasePersonnelRecord(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const ids = await relationshipIds(ctx, personId, scope.legalEntityId);
  if (ids.length === 0) return;
  const of = ctx.organization.id;
  await ctx.tx.delete(peopleRelationshipStatus).where(and(eq(peopleRelationshipStatus.organizationId, of), inArray(peopleRelationshipStatus.subjectId, ids)));
  await ctx.tx.delete(peopleContractTerms).where(and(eq(peopleContractTerms.organizationId, of), inArray(peopleContractTerms.subjectId, ids)));
  await ctx.tx.delete(peopleMovement).where(and(eq(peopleMovement.organizationId, of), inArray(peopleMovement.relationshipId, ids)));
  await ctx.tx.update(peopleRelationship)
    .set({ registrationNumber: null, workEmail: null, workPhone: null, cancelReason: null, externalPredecessor: null })
    .where(and(eq(peopleRelationship.organizationId, of), inArray(peopleRelationship.id, ids)));
}
