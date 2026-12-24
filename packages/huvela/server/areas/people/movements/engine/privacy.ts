/**
 * Processing Registry declarations of operation group `movements/engine` of the `people` area.
 * Spread into the area's `privacy.ts`.
 *
 * - `people.movement_authorities`: the Movement Authorities of Authorized Movements (ADR 0175):
 *   which record decided a Movement about one of the Person's relationships, what it covered (the
 *   values of the Movement, a termination's modality and notice regime), where it stands and who
 *   authorised, released or withdrew it; classes `employment` and `directory`. Part of the
 *   personnel record (basis: the contract), kept with it (`labour.records`). The Movements
 *   themselves are declared by the relationship core.
 *
 * The export handler lists the authorities of the Person's relationships; the erase handler deletes
 * those of the relationships with the Legal Entity being disposed of (the Movements' own disposal
 * takes them too).
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { peopleRelationship } from '../../relationships/core/schema';
import { peopleMovementAuthority } from './schema';

async function relationshipsOf(ctx: OperationContext, personId: Id, legalEntityId?: Id): Promise<Id[]> {
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.personId, personId),
      ...(legalEntityId ? [eq(peopleRelationship.legalEntityId, legalEntityId)] : []),
    ));
  return rows.map(row => row.id);
}

export const privacy = [
  {
    activity: 'people.movement_authorities',
    purposeKey: 'huvela.people.movements_engine.privacy.authorities',
    dataClasses: ['employment', 'directory'],
    tables: [peopleMovementAuthority],
    legalBasis: 'contract',
    retention: 'labour.records',
    async export(ctx: OperationContext, personId: Id) {
      const relationshipIds = await relationshipsOf(ctx, personId);
      if (relationshipIds.length === 0) return [];
      const rows = await ctx.tx.select().from(peopleMovementAuthority)
        .where(and(eq(peopleMovementAuthority.organizationId, ctx.organization.id), inArray(peopleMovementAuthority.relationshipId, relationshipIds)));
      return rows.map(row => ({
        movementId: row.movementId,
        relationshipId: row.relationshipId,
        kind: row.kind,
        state: row.state,
        covered: row.covered,
        expiresOn: row.expiresOn,
        authorizedAt: row.authorizedAt,
        settledAt: row.settledAt,
        reason: row.reason,
      }));
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      const relationshipIds = await relationshipsOf(ctx, personId, scope.legalEntityId);
      if (relationshipIds.length === 0) return;
      await ctx.tx.delete(peopleMovementAuthority)
        .where(and(eq(peopleMovementAuthority.organizationId, ctx.organization.id), inArray(peopleMovementAuthority.relationshipId, relationshipIds)));
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
