/**
 * Slot reservation for offers (ADR 0070), called inside the offer's own
 * command, which records its audit event: sending an offer reserves the lowest free Slot of its
 * requisition under the Slot's row lock, acceptance consumes it, and a decline, an expiry, a
 * withdrawal or a cancelled pre-hire releases it. Each is a Slot event. A frozen, expired, not yet
 * authorised or cancelled requisition reserves nothing.
 */
import { and, eq } from 'drizzle-orm';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { actorId, groupErrors } from '../configuration/errors';
import { recruitingToday } from '../configuration/kinds';
import { freeSlot } from './domain/slots';
import { findRequisition, slotsOf } from './requisitions';
import { recruitingRequisitionSlot, recruitingSlotEvent } from './schema';

const { refuse, notFound } = groupErrors('requisitions');

export async function lockSlot(ctx: CommandContext, slotId: Id) {
  const [slot] = await ctx.tx.select().from(recruitingRequisitionSlot)
    .where(and(eq(recruitingRequisitionSlot.organizationId, ctx.organization.id), eq(recruitingRequisitionSlot.id, slotId))).for('update');
  if (!slot) throw notFound('requisition_slot');
  return slot;
}

async function moveSlot(ctx: CommandContext, slot: typeof recruitingRequisitionSlot.$inferSelect, input: { state: 'authorised' | 'reserved' | 'consumed'; event: 'reserved' | 'released' | 'consumed'; offerId: Id; reason?: string | null }): Promise<void> {
  await ctx.tx.update(recruitingRequisitionSlot).set({ state: input.state, offerId: input.state === 'authorised' ? null : input.offerId, version: slot.version + 1 })
    .where(and(eq(recruitingRequisitionSlot.organizationId, ctx.organization.id), eq(recruitingRequisitionSlot.id, slot.id)));
  await ctx.tx.insert(recruitingSlotEvent).values({
    organizationId: ctx.organization.id,
    slotId: slot.id,
    requisitionId: slot.requisitionId,
    kind: input.event,
    reason: input.reason ?? null,
    at: ctx.clock.now(),
    offerId: input.offerId,
    recordedBy: actorId(ctx),
  });
}

/** Reserves a free Slot of the requisition for an offer and returns it; `no_slot` when none is free. */
export async function reserveSlot(ctx: CommandContext, input: { requisitionId: Id; offerId: Id; slotId?: Id }): Promise<Id> {
  const requisition = await findRequisition(ctx, input.requisitionId, { lock: true });
  if (requisition.state !== 'authorised') throw refuse('domain_rule_violated', 'not_authorised');
  if (requisition.frozen) throw refuse('domain_rule_violated', 'requisition_frozen');
  if (requisition.validUntil !== null && LocalDate.isBefore(requisition.validUntil, recruitingToday(ctx))) throw refuse('domain_rule_violated', 'requisition_expired');
  const slots = await slotsOf(ctx, [requisition.id], { lock: true });
  const slotId = input.slotId ? slots.find(slot => slot.id === input.slotId && slot.state === 'authorised')?.id ?? null : freeSlot(slots);
  if (slotId === null) throw refuse('domain_rule_violated', 'no_slot');
  await moveSlot(ctx, await lockSlot(ctx, slotId), { state: 'reserved', event: 'reserved', offerId: input.offerId });
  return slotId;
}

/** Consumes the Slot an accepted offer reserved. */
export async function consumeSlot(ctx: CommandContext, input: { slotId: Id; offerId: Id }): Promise<void> {
  const slot = await lockSlot(ctx, input.slotId);
  if (slot.state !== 'reserved' || slot.offerId !== input.offerId) throw refuse('domain_rule_violated', 'slot_not_reserved_by_offer');
  await moveSlot(ctx, slot, { state: 'consumed', event: 'consumed', offerId: input.offerId });
}

/** Releases the Slot of an offer that fell through (declined, expired, withdrawn, a cancelled pre-hire): it is free again. */
export async function releaseSlot(ctx: CommandContext, input: { slotId: Id; offerId: Id; reason: string }): Promise<void> {
  const slot = await lockSlot(ctx, input.slotId);
  if ((slot.state !== 'reserved' && slot.state !== 'consumed') || slot.offerId !== input.offerId) throw refuse('domain_rule_violated', 'slot_not_reserved_by_offer');
  await moveSlot(ctx, slot, { state: 'authorised', event: 'released', offerId: input.offerId, reason: input.reason });
}
