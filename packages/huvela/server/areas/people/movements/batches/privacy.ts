/**
 * Processing Registry declarations of operation group `movements/batches` of the `people` area.
 * Spread into the area's `privacy.ts`.
 *
 * - `people.movement_batches`: the Movement Batches that decided changes to many relationships at
 *   once (ADR 0015 item 5): their frozen membership (relationship ids), the values set for every
 *   member, and who drafted them; classes `employment` and `directory`. Part of the personnel record
 *   (basis: the contract), kept with it (`labour.records`). The Movements themselves are declared
 *   by the relationship core.
 *
 * The export handler lists the batches a Person's relationships were members of; the erase handler
 * takes the relationships of the Legal Entity being disposed of out of every batch's membership.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { peopleRelationship } from '../../relationships/core/schema';
import { peopleMovementBatch } from './schema';

async function relationshipsOf(ctx: OperationContext, personId: Id, legalEntityId?: Id): Promise<Id[]> {
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.personId, personId),
      ...(legalEntityId ? [eq(peopleRelationship.legalEntityId, legalEntityId)] : []),
    ));
  return rows.map(row => row.id);
}

/** The batches whose membership holds any of the relationships (read whole: an access request or a disposal is rare). */
async function batchesWith(ctx: OperationContext, relationshipIds: readonly Id[]) {
  if (relationshipIds.length === 0) return [];
  const rows = await ctx.tx.select().from(peopleMovementBatch).where(eq(peopleMovementBatch.organizationId, ctx.organization.id));
  return rows.filter(batch => batch.members.some(id => relationshipIds.includes(id)));
}

export const privacy = [
  {
    activity: 'people.movement_batches',
    purposeKey: 'huvela.people.movements_batches.privacy.batches',
    dataClasses: ['employment', 'directory'],
    tables: [peopleMovementBatch],
    legalBasis: 'contract',
    retention: 'labour.records',
    async export(ctx: OperationContext, personId: Id) {
      const relationshipIds = await relationshipsOf(ctx, personId);
      const batches = await batchesWith(ctx, relationshipIds);
      return batches.map(batch => ({
        id: batch.id,
        type: batch.type,
        reasonCode: batch.reasonCode,
        effectiveDate: batch.effectiveDate,
        state: batch.state,
        relationshipIds: batch.members.filter(id => relationshipIds.includes(id)),
      }));
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      const relationshipIds = await relationshipsOf(ctx, personId, scope.legalEntityId);
      for (const batch of await batchesWith(ctx, relationshipIds)) {
        await ctx.tx.update(peopleMovementBatch)
          .set({ members: batch.members.filter(id => !relationshipIds.includes(id)), staleMembers: batch.staleMembers.filter(id => !relationshipIds.includes(id)) })
          .where(inArray(peopleMovementBatch.id, [batch.id]));
      }
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
