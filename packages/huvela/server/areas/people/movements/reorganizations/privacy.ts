/**
 * Processing Registry declarations of operation group `movements/reorganizations` of the `people`
 * area. Spread into the area's `privacy.ts`.
 *
 * - `people.reorganizations`: Reorganization plans: the people they move (relationship ids and the
 *   values that change), the heads they appoint, and who drafted them; classes `employment` and
 *   `directory`. Part of the personnel record (basis: the contract), kept with it
 *   (`labour.records`). The structure itself holds no personal data (`org`).
 *
 * The export handler lists the plans that name a Person's relationships; the erase handler takes the
 * relationships of the Legal Entity being disposed of out of every plan's moves and appointments.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { peopleRelationship } from '../../relationships/core/schema';
import { peopleReorganization } from './schema';

async function relationshipsOf(ctx: OperationContext, personId: Id, legalEntityId?: Id): Promise<Id[]> {
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.personId, personId),
      ...(legalEntityId ? [eq(peopleRelationship.legalEntityId, legalEntityId)] : []),
    ));
  return rows.map(row => row.id);
}

/** The plans naming any of the relationships (read whole: an access request or a disposal is rare). */
async function plansNaming(ctx: OperationContext, relationshipIds: readonly Id[]) {
  if (relationshipIds.length === 0) return [];
  const rows = await ctx.tx.select().from(peopleReorganization).where(eq(peopleReorganization.organizationId, ctx.organization.id));
  return rows.filter(plan => plan.moves.some(move => relationshipIds.includes(move.relationshipId)) || plan.appointments.some(appointment => relationshipIds.includes(appointment.relationshipId)));
}

export const privacy = [
  {
    activity: 'people.reorganizations',
    purposeKey: 'huvela.people.movements_reorganizations.privacy.plans',
    dataClasses: ['employment', 'directory'],
    tables: [peopleReorganization],
    legalBasis: 'contract',
    retention: 'labour.records',
    async export(ctx: OperationContext, personId: Id) {
      const relationshipIds = await relationshipsOf(ctx, personId);
      return (await plansNaming(ctx, relationshipIds)).map(plan => ({
        id: plan.id,
        name: plan.name,
        effectiveDate: plan.effectiveDate,
        state: plan.state,
        moves: plan.moves.filter(move => relationshipIds.includes(move.relationshipId)),
        appointments: plan.appointments.filter(appointment => relationshipIds.includes(appointment.relationshipId)),
      }));
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      const relationshipIds = await relationshipsOf(ctx, personId, scope.legalEntityId);
      for (const plan of await plansNaming(ctx, relationshipIds)) {
        await ctx.tx.update(peopleReorganization).set({
          moves: plan.moves.filter(move => !relationshipIds.includes(move.relationshipId)),
          appointments: plan.appointments.filter(appointment => !relationshipIds.includes(appointment.relationshipId)),
        }).where(inArray(peopleReorganization.id, [plan.id]));
      }
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
