/**
 * What a Movement's reason means for a Legal Entity on a date: the reason class of the code and
 * whether the pack serving the Legal Entity marks it `compensable_at_data_base`, so that `pay`'s
 * Collective Adjustment can offset the increases made for it since the previous data-base (ADR
 * 0170). The same reading fact groups get in their validation context.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import type { LocalDate } from '../../../../kernel/time';
import { type MovementReason, reasonOf } from './domain/movement-types';
import { peopleMovement, peopleRelationship } from './schema';
import { relationshipPortFor } from './serving';

/** The reason of a stored code (a Movement's `reasonCode`); `null` when there is none. */
export async function movementReasonOf(ctx: OperationContext, input: { legalEntityId: Id; code: string | null; on: LocalDate }): Promise<MovementReason | null> {
  if (input.code === null) return null;
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  return reasonOf(input.code, relationshipPortFor(entity.country, input.on).port.compensableAtDataBase ?? []);
}

/**
 * The reasons of many Movements, each read for its own Legal Entity on its own effective date: what
 * `pay`'s Collective Adjustment reads for the Movements that wrote base pay since the previous
 * data-base. Like the group's other reads for areas, no access projection: the calling area decides
 * access for its own subject. A Movement with no reason maps to `null`; an unknown id is absent.
 */
export async function movementReasonsOf(ctx: OperationContext, input: { movementIds: readonly Id[] }): Promise<ReadonlyMap<Id, MovementReason | null>> {
  const ids = [...new Set(input.movementIds)];
  const out = new Map<Id, MovementReason | null>();
  if (ids.length === 0) return out;
  const rows = await ctx.tx.select({ id: peopleMovement.id, reasonCode: peopleMovement.reasonCode, effectiveDate: peopleMovement.effectiveDate, legalEntityId: peopleRelationship.legalEntityId })
    .from(peopleMovement)
    .innerJoin(peopleRelationship, and(eq(peopleRelationship.organizationId, peopleMovement.organizationId), eq(peopleRelationship.id, peopleMovement.relationshipId)))
    .where(and(eq(peopleMovement.organizationId, ctx.organization.id), inArray(peopleMovement.id, ids)));
  for (const row of rows) out.set(row.id, await movementReasonOf(ctx, { legalEntityId: row.legalEntityId, code: row.reasonCode, on: row.effectiveDate }));
  return out;
}
