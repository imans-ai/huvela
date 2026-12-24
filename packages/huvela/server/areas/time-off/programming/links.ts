/**
 * The one seam between the `programming` group and the groups of the area it builds on: `absences`
 * (the core's area write path) and `entitlements` (lots, the ledger and reservations). Every call
 * into them goes through here, so the rest of the group reads one small interface. The caller has
 * authorized the write and records the audit event of its own command; the ledger writes here
 * record theirs too, naming the lots, as the entitlements group's own operations do.
 *
 * A vacation draws on one lot only (the period it is granted for), so the reservation, the
 * consumption and the cash-out here name the lot, where the entitlements group's `reserve` and
 * `consume` allocate by deadline across a type's lots.
 *
 * - `regimeLots`: a relationship's statutory lots with their figures in days, without access (the
 *   reads decide access for the relationship themselves);
 * - `reserve` / `release`: what a programming not yet confirmed holds on its lot;
 * - `recordVacation`: one period as a confirmed Absence of the regime's type, with its consumption
 *   posted on the lot; `cancelVacation`: the Absence cancelled and its consumption reversed;
 * - `cashOut` / `reverseCashOutOf`: the days sold as a `cash_out` entry and its reversal;
 * - `reconcileRegimes`: the replay of the relationship's regimes now;
 * - `postOpening`: the figures of an opening row on the lot of its period;
 * - `awayBetween`, `restDays`: other absences on the board, the work pattern's rest days.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { segmentsOf } from '../absences/rows';
import { cancelForArea, recordForArea } from '../absences/system-writes';
import { away } from '../entitlements/absence-core';
import { figuresOf } from '../entitlements/domain/ledger';
import { Quantity } from '../entitlements/domain/quantity';
import { entitlementChanged } from '../entitlements/events';
import { lotKind } from '../entitlements/kinds';
import { type EntryRow, type LotRow, anchorsOf, appendEntry, lockLots, lotsWithEntries, upsertLot } from '../entitlements/lots';
import { workPattern } from '../entitlements/ports';
import { reconcileRelationship } from '../entitlements/reconcile';
import { release as releaseHeld, reverse } from '../entitlements/reservations';
import { timeOffEntitlementLot, timeOffLedgerEntry, timeOffLotReservation } from '../entitlements/schema';

/** A lot of a statutory regime as this group reads it, with its figures in days. */
export interface RegimeLot {
  readonly id: Id;
  readonly key: string;
  readonly absenceTypeCode: string;
  readonly regimeCode: string;
  readonly sequence: number;
  readonly earnFrom: LocalDate;
  readonly earnTo: LocalDate;
  readonly availableFrom: LocalDate;
  readonly useBy: LocalDate | null;
  readonly expiresOn: LocalDate | null;
  readonly state: LotRow['state'];
  readonly stateReason: string | null;
  readonly earned: number;
  readonly taken: number;
  readonly scheduled: number;
  readonly sold: number;
  readonly reserved: number;
  /** Free to program: the balance less what pending programmings and requests hold. */
  readonly available: number;
  readonly basis: readonly { readonly key: string; readonly params?: Readonly<Record<string, string | number>> }[];
}

const days = (quantity: Quantity) => Number(quantity);

/** The lots a relationship holds under statutory regimes, oldest first. Internal: no access is applied. */
export async function regimeLots(ctx: OperationContext, input: { relationshipId: Id; asOf: LocalDate }): Promise<readonly RegimeLot[]> {
  const { rows, facts } = await lotsWithEntries(ctx, { relationshipId: input.relationshipId });
  const lots: RegimeLot[] = [];
  for (const row of rows) {
    if (row.source !== 'regime' || row.regimeCode === null || row.regimeSequence === null) continue;
    const own = facts.find(item => item.id === row.id);
    if (!own) continue;
    const figures = figuresOf(own, input.asOf);
    lots.push({
      id: row.id,
      key: row.key,
      absenceTypeCode: row.absenceTypeCode,
      regimeCode: row.regimeCode,
      sequence: row.regimeSequence,
      earnFrom: row.earnFrom,
      earnTo: row.earnTo,
      availableFrom: row.availableFrom,
      useBy: row.useBy,
      expiresOn: row.expiresOn,
      state: row.state,
      stateReason: row.stateReason,
      earned: days(figures.earned),
      taken: days(figures.taken),
      scheduled: days(figures.scheduled),
      sold: days(figures.sold),
      reserved: days(figures.reserved),
      available: row.state === 'vested' || row.state === 'accruing' ? days(Quantity.minus(figures.balance, figures.reserved)) : 0,
      basis: row.basis.lines,
    });
  }
  return lots.sort((a, b) => a.sequence - b.sequence);
}

async function lotRow(ctx: OperationContext, relationshipId: Id, lotId: Id): Promise<LotRow | null> {
  const { rows } = await lotsWithEntries(ctx, { relationshipId });
  return rows.find(row => row.id === lotId) ?? null;
}

const lotSubject = (lot: LotRow) => ({ kind: lotKind, id: lot.id, personId: lot.personId, legalEntityId: lot.legalEntityId, employmentRelationshipId: lot.relationshipId });

async function changed(ctx: CommandContext, lot: LotRow, effectiveOn: LocalDate): Promise<void> {
  await publish(ctx, entitlementChanged, {
    subject: { kind: lotKind, id: lot.id },
    legalEntityId: lot.legalEntityId,
    data: { relationshipId: lot.relationshipId, legalEntityId: lot.legalEntityId, lotId: lot.id, change: 'posted', effectiveOn },
  });
}

/** Replays the relationship's regimes and reconciles the lots as of `asOf`. */
export async function reconcileRegimes(ctx: CommandContext, relationshipId: Id, asOf: LocalDate): Promise<void> {
  await reconcileRelationship(ctx, relationshipId, asOf);
}

/** Lets go of what a programming held. */
export async function release(ctx: CommandContext, programmingId: Id): Promise<void> {
  await releaseHeld(ctx, { requestId: programmingId, silent: true });
}

/** Holds days of the lot for a programming not yet confirmed (a reservation, not a ledger fact); replaces what it held. */
export async function reserve(ctx: CommandContext, input: { relationshipId: Id; lotId: Id; programmingId: Id; days: number; startsOn: LocalDate }): Promise<void> {
  await lockLots(ctx, input.relationshipId);
  await release(ctx, input.programmingId);
  const lot = await lotRow(ctx, input.relationshipId, input.lotId);
  if (!lot || input.days <= 0) return;
  const [row] = await ctx.tx.insert(timeOffLotReservation).values({
    organizationId: ctx.organization.id,
    lotId: lot.id,
    relationshipId: lot.relationshipId,
    personId: lot.personId,
    legalEntityId: lot.legalEntityId,
    requestId: input.programmingId,
    quantity: Quantity.of(input.days),
    startsOn: input.startsOn,
    state: 'active',
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.reservation.held',
    subject: lotSubject(lot),
    changes: [{ table: timeOffLotReservation, id: row!.id, fields: [timeOffLotReservation.quantity, timeOffLotReservation.state] }],
  });
}

/**
 * Writes one vacation period as a confirmed Absence of the regime's statutory type through the
 * core's area write path (origin `request`, naming the programming), and posts the consumption of
 * its segments on the lot, keyed as the entitlements group keys it so that its reversal finds it.
 */
export async function recordVacation(ctx: CommandContext, input: {
  relationshipId: Id;
  typeCode: string;
  lotId: Id | null;
  programmingId: Id;
  startsOn: LocalDate;
  endsOn: LocalDate;
  note: string | null;
  packData: Readonly<Record<string, unknown>>;
}): Promise<Id> {
  const absence = await recordForArea(ctx, {
    relationshipId: input.relationshipId,
    typeCode: input.typeCode,
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    dayPart: 'full',
    note: input.note,
    packData: input.packData,
    origin: 'request',
    originRef: input.programmingId,
    state: 'confirmed',
  });
  if (!input.lotId) return absence.id;
  await lockLots(ctx, input.relationshipId);
  const lot = await lotRow(ctx, input.relationshipId, input.lotId);
  if (!lot) return absence.id;
  for (const segment of await segmentsOf(ctx, [absence.id])) {
    if (segment.removed || segment.endsOn === null) continue;
    const quantity = Quantity.of(LocalDate.daysBetween(segment.startsOn, segment.endsOn) + 1);
    const entry = await appendEntry(ctx, {
      lot,
      kind: 'consumption',
      quantity: Quantity.negate(quantity),
      effectiveOn: segment.startsOn,
      absenceId: absence.id,
      absenceSegmentId: segment.id,
      requestId: input.programmingId,
      idempotencyKey: `consumption:${segment.id}:${lot.id}`,
    });
    if (!entry) continue;
    await recordAuditEvent(ctx, {
      action: 'time-off.ledger.consumed',
      subject: lotSubject(lot),
      changes: [{ table: timeOffLedgerEntry, id: entry.id, fields: [timeOffLedgerEntry.kind, timeOffLedgerEntry.quantity, timeOffLedgerEntry.effectiveOn] }],
    });
    await changed(ctx, lot, segment.startsOn);
  }
  return absence.id;
}

/** Marks what a confirmed programming held as consumed (its Absences and cash-out are posted). */
export async function settleReservation(ctx: CommandContext, programmingId: Id): Promise<void> {
  await ctx.tx.update(timeOffLotReservation)
    .set({ state: 'consumed', closedAt: ctx.clock.now() })
    .where(and(eq(timeOffLotReservation.organizationId, ctx.organization.id), eq(timeOffLotReservation.requestId, programmingId), eq(timeOffLotReservation.state, 'active')));
}

/** Cancels an Absence a programming wrote and returns its consumption to the lot. */
export async function cancelVacation(ctx: CommandContext, input: { relationshipId: Id; absenceId: Id; reason: string }): Promise<void> {
  const segments = (await segmentsOf(ctx, [input.absenceId])).map(segment => segment.id);
  await cancelForArea(ctx, { absenceId: input.absenceId, reason: input.reason });
  await reverse(ctx, { relationshipId: input.relationshipId, segmentIds: segments, reason: input.reason });
}

const cashOutKey = (programmingId: Id) => `vacation-cash-out:${programmingId}`;

/** Posts the days sold as a `cash_out` entry on the lot, once per programming. */
export async function cashOut(ctx: CommandContext, input: { relationshipId: Id; lotId: Id; programmingId: Id; days: number; effectiveOn: LocalDate }): Promise<void> {
  await lockLots(ctx, input.relationshipId);
  const lot = await lotRow(ctx, input.relationshipId, input.lotId);
  if (!lot || input.days <= 0) return;
  const entry = await appendEntry(ctx, {
    lot,
    kind: 'cash_out',
    quantity: Quantity.negate(Quantity.of(input.days)),
    effectiveOn: input.effectiveOn,
    requestId: input.programmingId,
    idempotencyKey: cashOutKey(input.programmingId),
  });
  if (!entry) return;
  await recordAuditEvent(ctx, {
    action: 'time-off.ledger.cashed_out',
    subject: lotSubject(lot),
    changes: [{ table: timeOffLedgerEntry, id: entry.id, fields: [timeOffLedgerEntry.kind, timeOffLedgerEntry.quantity, timeOffLedgerEntry.effectiveOn] }],
  });
  await changed(ctx, lot, input.effectiveOn);
}

/** Reverses the cash-out of a cancelled programming with an opposite `cash_out` entry naming it. */
export async function reverseCashOutOf(ctx: CommandContext, input: { relationshipId: Id; programmingId: Id; reason: string }): Promise<void> {
  await lockLots(ctx, input.relationshipId);
  const [posted] = await ctx.tx.select().from(timeOffLedgerEntry)
    .where(and(eq(timeOffLedgerEntry.organizationId, ctx.organization.id), eq(timeOffLedgerEntry.idempotencyKey, cashOutKey(input.programmingId))));
  if (!posted) return;
  const lot = await lotRow(ctx, input.relationshipId, posted.lotId);
  if (!lot) return;
  const entry = await appendEntry(ctx, {
    lot,
    kind: 'cash_out',
    quantity: Quantity.negate(posted.quantity),
    effectiveOn: posted.effectiveOn,
    reason: input.reason,
    requestId: input.programmingId,
    reversesEntryId: posted.id,
    idempotencyKey: `${cashOutKey(input.programmingId)}:reversal`,
  });
  if (!entry) return;
  await recordAuditEvent(ctx, {
    action: 'time-off.ledger.reversed',
    subject: lotSubject(lot),
    reason: input.reason,
    changes: [{ table: timeOffLedgerEntry, id: entry.id, fields: [timeOffLedgerEntry.kind, timeOffLedgerEntry.quantity] }],
  });
  await changed(ctx, lot, posted.effectiveOn);
}

// ---------------------------------------------------------------------------------------------
// The opening state

const openingAnchorKey = (regimeCode: string) => `opening:${regimeCode}`;

/**
 * Keeps the marker the replay reads its anchor from (ADR 0018): an `opening` lot of the regime's
 * type naming the sequence and first day of the earliest opening row, which holds nothing and can
 * never be drawn on. With no row left, the marker goes and the replay starts at admission again.
 */
export async function placeOpeningAnchor(ctx: CommandContext, input: {
  relationshipId: Id;
  regimeCode: string;
  absenceTypeCode: string;
  anchor: { readonly sequence: number; readonly earnFrom: LocalDate; readonly importRunId: Id | null } | null;
}): Promise<void> {
  await lockLots(ctx, input.relationshipId);
  const key = openingAnchorKey(input.regimeCode);
  const conditions = [
    eq(timeOffEntitlementLot.organizationId, ctx.organization.id),
    eq(timeOffEntitlementLot.relationshipId, input.relationshipId),
    eq(timeOffEntitlementLot.absenceTypeCode, input.absenceTypeCode),
    eq(timeOffEntitlementLot.key, key),
  ];
  if (!input.anchor) {
    await ctx.tx.delete(timeOffEntitlementLot).where(and(...conditions));
    return;
  }
  const [existing] = await ctx.tx.select().from(timeOffEntitlementLot).where(and(...conditions));
  if (existing && (existing.regimeSequence !== input.anchor.sequence || existing.earnFrom !== input.anchor.earnFrom)) {
    await ctx.tx.update(timeOffEntitlementLot)
      .set({ regimeSequence: input.anchor.sequence, earnFrom: input.anchor.earnFrom, earnTo: input.anchor.earnFrom, availableFrom: input.anchor.earnFrom, version: existing.version + 1 })
      .where(and(eq(timeOffEntitlementLot.organizationId, ctx.organization.id), eq(timeOffEntitlementLot.id, existing.id)));
    return;
  }
  if (existing) return;
  await upsertLot(ctx, {
    relationship: await anchorsOf(ctx, input.relationshipId),
    absenceTypeCode: input.absenceTypeCode,
    key,
    source: 'opening',
    earnFrom: input.anchor.earnFrom,
    earnTo: input.anchor.earnFrom,
    availableFrom: input.anchor.earnFrom,
    useBy: null,
    expiresOn: null,
    unit: 'calendar_days',
    state: 'closed',
    regimeCode: input.regimeCode,
    regimeSequence: input.anchor.sequence,
    importRunId: input.anchor.importRunId,
    basis: { lines: [{ key: 'huvela.time_off_programming.basis.opening_anchor', params: { sequence: input.anchor.sequence, from: input.anchor.earnFrom } }] },
  });
}

/**
 * Closes the regime's lots of the periods before the anchor: the opening state says their history
 * is outside Huvela, so they are neither drawn on nor left waiting for review. A later replay
 * without the anchor (the opening row removed) opens them again.
 */
export async function closeBeforeAnchor(ctx: CommandContext, input: { relationshipId: Id; regimeCode: string; sequence: number }): Promise<void> {
  await lockLots(ctx, input.relationshipId);
  const { rows } = await lotsWithEntries(ctx, { relationshipId: input.relationshipId });
  const reason = 'huvela.time_off_programming.reasons.before_opening';
  for (const lot of rows) {
    if (lot.source !== 'regime' || lot.regimeCode !== input.regimeCode || lot.regimeSequence === null || lot.regimeSequence >= input.sequence) continue;
    if (lot.state === 'closed' && lot.stateReason === reason) continue;
    await ctx.tx.update(timeOffEntitlementLot)
      .set({ state: 'closed', stateReason: reason, version: lot.version + 1 })
      .where(and(eq(timeOffEntitlementLot.organizationId, ctx.organization.id), eq(timeOffEntitlementLot.id, lot.id)));
    await recordAuditEvent(ctx, {
      action: 'time-off.lot.closed',
      subject: lotSubject(lot),
      reason,
      changes: [{ table: timeOffEntitlementLot, id: lot.id, fields: [{ column: timeOffEntitlementLot.state, from: lot.state, to: 'closed' }] }],
    });
  }
}

/** What an opening row says of its period: days taken and sold before the cutover, and the band's reduction. */
export interface OpeningFigures {
  readonly taken: number;
  readonly sold: number;
  /** Days the period's band loses for the unjustified absences the row reports (0 or negative). */
  readonly reduction: number;
  readonly importRunId: Id | null;
}

/**
 * Brings the entries an opening row posted on its period's lot in line with the row: days taken as
 * `consumption`, days sold as `cash_out`, the band's reduction as an `adjustment`, each posting
 * only the difference from what the row posted before, so recording a row twice posts nothing.
 * `null` figures (a removed row) take back everything the row posted.
 */
export async function postOpening(ctx: CommandContext, input: { relationshipId: Id; rowId: Id; regimeCode: string; sequence: number; figures: OpeningFigures | null; on: LocalDate }): Promise<boolean> {
  await lockLots(ctx, input.relationshipId);
  const { rows, entries } = await lotsWithEntries(ctx, { relationshipId: input.relationshipId });
  const prefix = `vacation-opening:${input.rowId}:`;
  const own = entries.filter(entry => entry.idempotencyKey?.startsWith(prefix));
  const lot = rows.find(row => row.source === 'regime' && row.regimeCode === input.regimeCode && row.regimeSequence === input.sequence)
    ?? rows.find(row => own.some(entry => entry.lotId === row.id))
    ?? null;
  if (!lot) return false;
  const targets: readonly { kind: EntryRow['kind']; quantity: Quantity }[] = [
    { kind: 'consumption', quantity: Quantity.negate(Quantity.of(input.figures?.taken ?? 0)) },
    { kind: 'cash_out', quantity: Quantity.negate(Quantity.of(input.figures?.sold ?? 0)) },
    { kind: 'adjustment', quantity: Quantity.of(input.figures?.reduction ?? 0) },
  ];
  for (const target of targets) {
    const posted = own.filter(entry => entry.kind === target.kind);
    const delta = Quantity.minus(target.quantity, Quantity.sum(posted.map(entry => entry.quantity)));
    if (Quantity.isZero(delta)) continue;
    const entry = await appendEntry(ctx, {
      lot,
      kind: target.kind,
      quantity: delta,
      effectiveOn: input.on,
      reason: 'huvela.time_off_programming.reasons.opening',
      importRunId: input.figures?.importRunId ?? null,
      idempotencyKey: `${prefix}${target.kind}:${posted.length}`,
    });
    if (!entry) continue;
    await recordAuditEvent(ctx, {
      action: 'time-off.ledger.opening_posted',
      subject: lotSubject(lot),
      changes: [{ table: timeOffLedgerEntry, id: entry.id, fields: [timeOffLedgerEntry.kind, timeOffLedgerEntry.quantity, timeOffLedgerEntry.effectiveOn] }],
    });
    await changed(ctx, lot, input.on);
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Reads for the board and the checks

/** Other absences of the relationships that overlap a range, for the board, by relationship (no type, no reason). */
export async function awayBetween(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }): Promise<ReadonlyMap<Id, readonly { absenceId: Id; from: LocalDate; to: LocalDate }[]>> {
  const out = new Map<Id, { absenceId: Id; from: LocalDate; to: LocalDate }[]>();
  for (const [relationshipId, entries] of await away(ctx, input)) {
    out.set(relationshipId, entries.map(entry => ({ absenceId: entry.absenceId, from: entry.from, to: entry.to })));
  }
  return out;
}

/** Whether each date of a range is a rest day of the relationship, as time tracking knows it, or `unknown`. */
export async function restDays(ctx: OperationContext, input: { relationshipId: Id; from: LocalDate; to: LocalDate }): Promise<ReadonlyMap<string, boolean> | 'unknown'> {
  const provider = workPattern();
  if (!provider) return 'unknown';
  const answer = await provider.workPattern(ctx, input);
  if (answer === 'unknown') return 'unknown';
  return new Map(answer.map(day => [day.date as string, day.restDay]));
}
