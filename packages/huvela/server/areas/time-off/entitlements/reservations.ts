/**
 * Reservation, consumption and reversal across lots, the operations other groups of the area call
 * inside their own commands. Each locks the relationship's lots first, so two requests cannot draw
 * the same quantity; the caller has authorized the write and records the audit event of its own
 * command (these record one too, naming the lots, so the trail shows the ledger).
 *
 * - `reserve`: a pending request holds its quantity on the lots it would draw from, earliest
 *   deadline first. A shortfall beyond the negative limit is refused, unless the caller only wants
 *   to know (`check`), which a draft and the request form use.
 * - `release`: the request was rejected, withdrawn or cancelled before approval.
 * - `consume`: the Absence was written; the reservations become `consumption` entries per segment
 *   (re-allocated when the segments' quantity differs from what was reserved).
 * - `reverse`: a cancelled, shortened or interrupted absence returns its quantity to the original
 *   lots with `reversal` entries; a lot already past its expiry keeps the reversal but the quantity
 *   is not usable until HR restores it.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import type { LocalDate } from '../../../kernel/time';
import { negativeLimitFor } from './assignments';
import { type Allocation, allocate } from './domain/ledger';
import { Quantity } from './domain/quantity';
import { refuse } from './errors';
import { entitlementChanged } from './events';
import { lotKind } from './kinds';
import { appendEntry, lockLots, lotsWithEntries } from './lots';
import { timeOffLedgerEntry, timeOffLotReservation } from './schema';

/** What a quantity would draw for a relationship and type on a date, without writing anything. */
export async function checkDraw(ctx: OperationContext, input: { relationshipId: Id; absenceTypeCode: string; quantity: Quantity; on: LocalDate; excludeRequestId?: Id | null }): Promise<Allocation & { readonly hasLots: boolean }> {
  const { facts } = await lotsWithEntries(ctx, { relationshipId: input.relationshipId, absenceTypeCodes: [input.absenceTypeCode], excludeRequestId: input.excludeRequestId ?? null });
  const negativeLimit = await negativeLimitFor(ctx, { relationshipId: input.relationshipId, absenceTypeCode: input.absenceTypeCode, on: input.on });
  return { ...allocate(facts, input.quantity, { on: input.on, negativeLimit }), hasLots: facts.length > 0 };
}

/**
 * Holds a request's quantity on lots. Replaces what the request held before (a new revision). With
 * no lot at all (a type that draws on no entitlement) it holds nothing; a shortfall is refused.
 */
export async function reserve(ctx: CommandContext, input: { relationshipId: Id; absenceTypeCode: string; requestId: Id; quantity: Quantity; startsOn: LocalDate }): Promise<{ readonly draws: readonly { lotId: Id; quantity: Quantity }[]; readonly negative: Quantity }> {
  await lockLots(ctx, input.relationshipId);
  await release(ctx, { requestId: input.requestId, silent: true });
  const draw = await checkDraw(ctx, { relationshipId: input.relationshipId, absenceTypeCode: input.absenceTypeCode, quantity: input.quantity, on: input.startsOn, excludeRequestId: input.requestId });
  if (!draw.hasLots) return { draws: [], negative: Quantity.zero };
  if (draw.state === 'shortfall') throw refuse('domain_rule_violated', 'insufficient_balance', ['periods'], { missing: draw.missing, available: draw.available });
  const { rows } = await lotsWithEntries(ctx, { relationshipId: input.relationshipId, absenceTypeCodes: [input.absenceTypeCode] });
  for (const item of draw.draws) {
    const lot = rows.find(row => row.id === item.lotId);
    if (!lot) continue;
    const [row] = await ctx.tx.insert(timeOffLotReservation).values({
      organizationId: ctx.organization.id,
      lotId: lot.id,
      relationshipId: lot.relationshipId,
      personId: lot.personId,
      legalEntityId: lot.legalEntityId,
      requestId: input.requestId,
      quantity: item.quantity,
      startsOn: input.startsOn,
      state: 'active',
    }).returning();
    await recordAuditEvent(ctx, {
      action: 'time-off.reservation.held',
      subject: { kind: lotKind, id: lot.id, personId: lot.personId, legalEntityId: lot.legalEntityId, employmentRelationshipId: lot.relationshipId },
      changes: [{ table: timeOffLotReservation, id: row!.id, fields: [timeOffLotReservation.quantity, timeOffLotReservation.state] }],
    });
  }
  return { draws: draw.draws.map(item => ({ lotId: item.lotId as Id, quantity: item.quantity })), negative: draw.negative };
}

/** Releases what a request holds. `silent` skips the audit event when nothing was held. */
export async function release(ctx: CommandContext, input: { requestId: Id; silent?: boolean }): Promise<number> {
  const released = await ctx.tx.update(timeOffLotReservation)
    .set({ state: 'released', closedAt: ctx.clock.now() })
    .where(and(eq(timeOffLotReservation.organizationId, ctx.organization.id), eq(timeOffLotReservation.requestId, input.requestId), eq(timeOffLotReservation.state, 'active')))
    .returning();
  for (const row of released) {
    await recordAuditEvent(ctx, {
      action: 'time-off.reservation.released',
      subject: { kind: lotKind, id: row.lotId, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId },
      changes: [{ table: timeOffLotReservation, id: row.id, fields: [timeOffLotReservation.state] }],
    });
  }
  return released.length;
}

/** One written segment to post consumption for. */
export interface ConsumedSegment {
  readonly id: Id;
  readonly startsOn: LocalDate;
  readonly quantity: Quantity;
}

/**
 * Posts consumption for the segments of an Absence, drawing first on what the request reserved and
 * then, for any difference, on the lots in deadline order. Releases the reservations. Called by the
 * request's approval effect, and by the absence core for an Absence HR records with no request.
 */
export async function consume(ctx: CommandContext, input: { relationshipId: Id; absenceTypeCode: string; absenceId: Id; requestId: Id | null; segments: readonly ConsumedSegment[]; allowNegative?: boolean }): Promise<void> {
  await lockLots(ctx, input.relationshipId);
  const held = input.requestId
    ? await ctx.tx.select().from(timeOffLotReservation)
        .where(and(eq(timeOffLotReservation.organizationId, ctx.organization.id), eq(timeOffLotReservation.requestId, input.requestId), eq(timeOffLotReservation.state, 'active')))
    : [];
  const { rows, facts } = await lotsWithEntries(ctx, { relationshipId: input.relationshipId, absenceTypeCodes: [input.absenceTypeCode], excludeRequestId: input.requestId });
  if (rows.length === 0) {
    if (input.requestId) await release(ctx, { requestId: input.requestId, silent: true });
    return;
  }
  // What the request still holds per lot, drawn down segment by segment.
  const remainingHeld = new Map<string, Quantity>();
  for (const item of held) remainingHeld.set(item.lotId, Quantity.plus(remainingHeld.get(item.lotId) ?? Quantity.zero, item.quantity));

  for (const segment of input.segments) {
    let remaining = segment.quantity;
    const draws: { lotId: string; quantity: Quantity }[] = [];
    for (const [lotId, quantity] of remainingHeld) {
      if (!Quantity.isPositive(remaining)) break;
      const take = Quantity.min(quantity, remaining);
      if (!Quantity.isPositive(take)) continue;
      draws.push({ lotId, quantity: take });
      remainingHeld.set(lotId, Quantity.minus(quantity, take));
      remaining = Quantity.minus(remaining, take);
    }
    if (Quantity.isPositive(remaining)) {
      const negativeLimit = input.allowNegative
        ? Quantity.of(100_000)
        : await negativeLimitFor(ctx, { relationshipId: input.relationshipId, absenceTypeCode: input.absenceTypeCode, on: segment.startsOn });
      const extra = allocate(facts, remaining, { on: segment.startsOn, negativeLimit });
      if (extra.state === 'shortfall') throw refuse('domain_rule_violated', 'insufficient_balance', null, { missing: extra.missing, available: extra.available });
      // One entry per lot and segment (its idempotency key): what was held and the extra drawn on the same lot are one consumption.
      for (const draw of extra.draws) {
        const same = draws.find(item => item.lotId === draw.lotId);
        if (same) same.quantity = Quantity.plus(same.quantity, draw.quantity);
        else draws.push({ lotId: draw.lotId, quantity: draw.quantity });
      }
    }
    for (const item of draws) {
      const lot = rows.find(row => row.id === item.lotId);
      if (!lot) continue;
      const entry = await appendEntry(ctx, {
        lot,
        kind: 'consumption',
        quantity: Quantity.negate(item.quantity),
        effectiveOn: segment.startsOn,
        absenceId: input.absenceId,
        absenceSegmentId: segment.id,
        requestId: input.requestId,
        idempotencyKey: `consumption:${segment.id}:${lot.id}`,
      });
      if (!entry) continue;
      await recordAuditEvent(ctx, {
        action: 'time-off.ledger.consumed',
        subject: { kind: lotKind, id: lot.id, personId: lot.personId, legalEntityId: lot.legalEntityId, employmentRelationshipId: lot.relationshipId },
        changes: [{ table: timeOffLedgerEntry, id: entry.id, fields: [timeOffLedgerEntry.kind, timeOffLedgerEntry.quantity, timeOffLedgerEntry.effectiveOn] }],
      });
      await publish(ctx, entitlementChanged, {
        subject: { kind: lotKind, id: lot.id },
        legalEntityId: lot.legalEntityId,
        data: { relationshipId: lot.relationshipId, legalEntityId: lot.legalEntityId, lotId: lot.id, change: 'posted', effectiveOn: segment.startsOn },
      });
    }
  }
  if (input.requestId) {
    await ctx.tx.update(timeOffLotReservation)
      .set({ state: 'consumed', closedAt: ctx.clock.now() })
      .where(and(eq(timeOffLotReservation.organizationId, ctx.organization.id), eq(timeOffLotReservation.requestId, input.requestId), eq(timeOffLotReservation.state, 'active')));
  }
}

/**
 * Returns the consumption of segments to its original lots with `reversal` entries, each naming the
 * entry it reverses, once. A shortened segment passes, in `returned`, the quantity to give back.
 */
export async function reverse(ctx: CommandContext, input: { relationshipId: Id; segmentIds: readonly Id[]; reason: string; returned?: ReadonlyMap<Id, Quantity> }): Promise<void> {
  if (input.segmentIds.length === 0) return;
  await lockLots(ctx, input.relationshipId);
  const consumed = await ctx.tx.select().from(timeOffLedgerEntry)
    .where(and(
      eq(timeOffLedgerEntry.organizationId, ctx.organization.id),
      eq(timeOffLedgerEntry.kind, 'consumption'),
      inArray(timeOffLedgerEntry.absenceSegmentId, [...input.segmentIds]),
    ));
  const { rows } = await lotsWithEntries(ctx, { relationshipId: input.relationshipId });
  for (const entry of consumed) {
    const lot = rows.find(row => row.id === entry.lotId);
    if (!lot || !entry.absenceSegmentId) continue;
    const cap = input.returned?.get(entry.absenceSegmentId);
    const full = Quantity.negate(entry.quantity);
    const quantity = cap ? Quantity.min(cap, full) : full;
    const reversal = await appendEntry(ctx, {
      lot,
      kind: 'reversal',
      quantity,
      effectiveOn: entry.effectiveOn,
      reason: input.reason,
      absenceId: entry.absenceId,
      absenceSegmentId: entry.absenceSegmentId,
      requestId: entry.requestId,
      reversesEntryId: entry.id,
      idempotencyKey: `reversal:${entry.id}`,
    });
    if (!reversal) continue;
    await recordAuditEvent(ctx, {
      action: 'time-off.ledger.reversed',
      subject: { kind: lotKind, id: lot.id, personId: lot.personId, legalEntityId: lot.legalEntityId, employmentRelationshipId: lot.relationshipId },
      reason: input.reason,
      changes: [{ table: timeOffLedgerEntry, id: reversal.id, fields: [timeOffLedgerEntry.kind, timeOffLedgerEntry.quantity] }],
    });
  }
}
