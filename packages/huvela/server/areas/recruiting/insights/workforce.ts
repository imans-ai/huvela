import { and, desc, eq, inArray, lt, notExists } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant, LocalDate } from '../../../kernel/time';
import { recruitingOpening as openings } from '../openings/schema';
import { recruitingRequisition as requisitions, recruitingRequisitionSlot as slots, recruitingSlotEvent as events } from '../requisitions/schema';

/** Inputs to the aggregate Workforce Bridge, never exposed as recruiting rows to its readers. */
export async function workforceSlotFacts(ctx: OperationContext, input: { on: LocalDate; legalEntityId?: Id }) {
  const confidential = ctx.tx.select({ id: openings.id }).from(openings).where(and(
    eq(openings.organizationId, ctx.organization.id), eq(openings.requisitionId, requisitions.id), eq(openings.confidential, true),
  ));
  const lastEvent = ctx.tx.selectDistinctOn([events.slotId], { slotId: events.slotId, state: events.kind }).from(events)
    .where(and(eq(events.organizationId, ctx.organization.id), lt(events.at, Instant.parse(`${LocalDate.addDays(input.on, 1)}T00:00:00Z`))))
    .orderBy(events.slotId, desc(events.at), desc(events.id)).as('workforce_slot_state');
  return ctx.tx.select({
    requisitionId: requisitions.id, legalEntityId: requisitions.legalEntityId, unitId: requisitions.unitId,
    establishmentId: requisitions.establishmentId, costCentreId: slots.costCentreId, fte: slots.fte,
    kind: requisitions.kind, replacesRelationshipId: slots.replacesRelationshipId,
  }).from(requisitions)
    .innerJoin(slots, and(eq(slots.organizationId, requisitions.organizationId), eq(slots.requisitionId, requisitions.id)))
    .innerJoin(lastEvent, eq(lastEvent.slotId, slots.id))
    .where(and(eq(requisitions.organizationId, ctx.organization.id), notExists(confidential), inArray(lastEvent.state, ['authorised', 'reserved', 'released']),
      input.legalEntityId ? eq(requisitions.legalEntityId, input.legalEntityId) : undefined));
}
