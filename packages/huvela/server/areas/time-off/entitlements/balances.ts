/**
 * The balance reads (module map): `balances` and `ledger`, through the access module, under a lens
 * (the worker's own, a manager's reports', HR's Grant). Every figure is derived from the lots, the
 * entries and the active reservations as of a date; nothing is a stored counter.
 *
 * Per lot and in total: earned, taken, scheduled, sold, expired, reserved and available, the
 * deadline, what expires when, and whether the quantity is only an estimate (an accruing regime
 * period, shown as "about N days earned so far", never as available). A type whose entitlement is
 * a regime the pack does not support answers `unsupported`, never a computed zero; a regime type
 * with no lot yet (an imported worker without the opening state) answers `unknown`.
 */
import { and, asc, eq, getTableColumns } from 'drizzle-orm';
import { capability } from '../../../kernel/country';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { type TypeFacts, type TypeName, typeFacts } from './absence-core';
import { type Lens, readAnchored } from './access';
import { type LotFacts, deadlineOf, figuresOf, totalOf } from './domain/ledger';
import { Quantity } from './domain/quantity';
import type { Unit } from './domain/units';
import { notFound } from './errors';
import { entitlementsToday, lotKind } from './kinds';
import { anchorsOf } from './lots';
import { entitlementRegimesPort } from './ports';
import { type LotBasis, timeOffEntitlementLot, timeOffLedgerEntry, timeOffLotReservation } from './schema';

export interface LotView {
  readonly id: Id;
  readonly key: string;
  readonly source: 'policy' | 'regime' | 'opening' | 'manual';
  readonly earnFrom: LocalDate;
  readonly earnTo: LocalDate;
  readonly availableFrom: LocalDate;
  readonly useBy: LocalDate | null;
  readonly expiresOn: LocalDate | null;
  readonly deadline: LocalDate | null;
  readonly state: LotFacts['state'];
  readonly stateReasonKey: string | null;
  readonly unit: Unit;
  readonly earned: string;
  readonly taken: string;
  readonly scheduled: string;
  readonly sold: string;
  readonly expired: string;
  readonly reserved: string;
  readonly balance: string;
  readonly available: string;
  /** An accruing regime period: the earned figure is an estimate and none of it can be booked yet. */
  readonly estimate: boolean;
  readonly basis: LotBasis;
}

export interface TypeBalanceView {
  readonly absenceTypeCode: string;
  readonly name: TypeName | null;
  readonly category: string | null;
  readonly unit: Unit | null;
  /** `known`; `unknown` (no lot and no answer yet: an import without the opening state); `unsupported` (a regime the pack does not compute). */
  readonly status: 'known' | 'unknown' | 'unsupported';
  readonly lots: readonly LotView[];
  readonly total: { readonly earned: string; readonly taken: string; readonly scheduled: string; readonly sold: string; readonly expired: string; readonly reserved: string; readonly available: string };
  /** The earliest deadline among usable lots with something left, and how much must be used by it. */
  readonly nextDeadline: { readonly on: LocalDate; readonly quantity: string } | null;
}

export interface BalancesView {
  readonly relationshipId: Id;
  readonly asOf: LocalDate;
  readonly types: readonly TypeBalanceView[];
}

type LotRow = typeof timeOffEntitlementLot.$inferSelect;
type EntryRow = typeof timeOffLedgerEntry.$inferSelect;

async function readLots(ctx: OperationContext, lens: Lens, relationshipId: Id): Promise<LotRow[]> {
  const rows = await readAnchored<LotRow>(ctx, {
    lens,
    subjectKind: lotKind,
    table: timeOffEntitlementLot,
    query: (where, select) => ctx.tx.select({ ...getTableColumns(timeOffEntitlementLot), ...select }).from(timeOffEntitlementLot)
      .where(and(eq(timeOffEntitlementLot.organizationId, ctx.organization.id), eq(timeOffEntitlementLot.relationshipId, relationshipId), where))
      .orderBy(asc(timeOffEntitlementLot.earnFrom), asc(timeOffEntitlementLot.id)),
  });
  return rows.filter(row => row.accessHidden.length === 0) as unknown as LotRow[];
}

async function readEntries(ctx: OperationContext, lens: Lens, relationshipId: Id, lotId?: Id): Promise<EntryRow[]> {
  const rows = await readAnchored<EntryRow>(ctx, {
    lens,
    subjectKind: lotKind,
    table: timeOffLedgerEntry,
    query: (where, select) => ctx.tx.select({ ...getTableColumns(timeOffLedgerEntry), ...select }).from(timeOffLedgerEntry)
      .where(and(
        eq(timeOffLedgerEntry.organizationId, ctx.organization.id),
        eq(timeOffLedgerEntry.relationshipId, relationshipId),
        ...(lotId ? [eq(timeOffLedgerEntry.lotId, lotId)] : []),
        where,
      ))
      .orderBy(asc(timeOffLedgerEntry.effectiveOn), asc(timeOffLedgerEntry.id)),
  });
  return rows.filter(row => row.accessHidden.length === 0) as unknown as EntryRow[];
}

async function activeReservations(ctx: OperationContext, relationshipId: Id): Promise<Map<Id, Quantity>> {
  const rows = await ctx.tx.select().from(timeOffLotReservation)
    .where(and(eq(timeOffLotReservation.organizationId, ctx.organization.id), eq(timeOffLotReservation.relationshipId, relationshipId), eq(timeOffLotReservation.state, 'active')));
  const map = new Map<Id, Quantity>();
  for (const row of rows) map.set(row.lotId, Quantity.plus(map.get(row.lotId) ?? Quantity.zero, row.quantity));
  return map;
}

function lotView(row: LotRow, entries: readonly EntryRow[], reserved: Quantity, asOf: LocalDate): LotView {
  const facts: LotFacts = {
    id: row.id,
    state: row.state,
    earnFrom: row.earnFrom,
    availableFrom: row.availableFrom,
    useBy: row.useBy,
    expiresOn: row.expiresOn,
    entries: entries.filter(entry => entry.lotId === row.id).map(entry => ({ kind: entry.kind, quantity: entry.quantity, effectiveOn: entry.effectiveOn })),
    reserved,
  };
  const figures = figuresOf(facts, asOf);
  const estimate = row.source === 'regime' && row.state === 'accruing';
  return {
    id: row.id,
    key: row.key,
    source: row.source,
    earnFrom: row.earnFrom,
    earnTo: row.earnTo,
    availableFrom: row.availableFrom,
    useBy: row.useBy,
    expiresOn: row.expiresOn,
    deadline: deadlineOf(row),
    state: row.state,
    stateReasonKey: row.stateReason,
    unit: row.unit,
    earned: figures.earned,
    taken: figures.taken,
    scheduled: figures.scheduled,
    sold: figures.sold,
    expired: figures.expired,
    reserved: figures.reserved,
    balance: figures.balance,
    available: estimate ? Quantity.zero : figures.available,
    estimate,
    basis: row.basis,
  };
}

async function typeStatus(ctx: OperationContext, type: TypeFacts | null, legalEntityId: Id, asOf: LocalDate, hasLots: boolean): Promise<TypeBalanceView['status']> {
  if (hasLots) return 'known';
  if (type?.entitlementSource.kind === 'regime') {
    const entity = await getLegalEntity(ctx, { id: legalEntityId });
    if (capability(entity, entitlementRegimesPort, asOf).level === 'unsupported') return 'unsupported';
    return 'unknown';
  }
  return 'known';
}

/** The balance of a relationship as of a date, per type and lot, under a lens. */
export async function balancesFor(ctx: OperationContext, input: { lens: Lens; relationshipId: Id; asOf?: LocalDate | null; absenceTypeCodes?: readonly string[] | null }): Promise<BalancesView> {
  const relationship = await anchorsOf(ctx, input.relationshipId);
  const asOf = input.asOf ?? entitlementsToday(ctx);
  const rows = (await readLots(ctx, input.lens, relationship.id)).filter(row => !input.absenceTypeCodes || input.absenceTypeCodes.includes(row.absenceTypeCode));
  const entries = rows.length > 0 ? await readEntries(ctx, input.lens, relationship.id) : [];
  const reserved = await activeReservations(ctx, relationship.id);
  const typeCodes = [...new Set([...rows.map(row => row.absenceTypeCode), ...(input.absenceTypeCodes ?? [])])];
  const types: TypeBalanceView[] = [];
  for (const typeCode of typeCodes) {
    const type = await typeFacts(ctx, { code: typeCode, legalEntityId: relationship.legalEntityId, on: asOf });
    const lots = rows.filter(row => row.absenceTypeCode === typeCode).map(row => lotView(row, entries, reserved.get(row.id) ?? Quantity.zero, asOf));
    const figures = lots.map(lot => ({
      earned: lot.earned as Quantity,
      taken: lot.taken as Quantity,
      scheduled: lot.scheduled as Quantity,
      sold: lot.sold as Quantity,
      expired: lot.expired as Quantity,
      balance: lot.balance as Quantity,
      reserved: lot.reserved as Quantity,
      available: lot.available as Quantity,
      usable: true,
    }));
    const total = totalOf(figures);
    const pending = lots.filter(lot => lot.deadline !== null && Quantity.isPositive(lot.available as Quantity) && !lot.estimate)
      .sort((a, b) => LocalDate.compare(a.deadline!, b.deadline!))[0];
    types.push({
      absenceTypeCode: typeCode,
      name: type?.name ?? null,
      category: type?.category ?? null,
      unit: type?.unit ?? lots[0]?.unit ?? null,
      status: await typeStatus(ctx, type, relationship.legalEntityId, asOf, lots.length > 0),
      lots,
      total: { earned: total.earned, taken: total.taken, scheduled: total.scheduled, sold: total.sold, expired: total.expired, reserved: total.reserved, available: total.available },
      nextDeadline: pending ? { on: pending.deadline!, quantity: pending.available } : null,
    });
  }
  return { relationshipId: relationship.id, asOf, types };
}

/** HR's balance read for any relationship in their Grant. */
export const balances = defineQuery('time-off.balances', async (ctx, input: { relationshipId: Id; asOf?: LocalDate | null; typeCodes?: readonly string[] | null }): Promise<BalancesView> =>
  balancesFor(ctx, { lens: 'hr', relationshipId: input.relationshipId, asOf: input.asOf ?? null, absenceTypeCodes: input.typeCodes ?? null }));

export interface LedgerEntryView {
  readonly id: Id;
  readonly lotId: Id;
  readonly kind: EntryRow['kind'];
  readonly quantity: string;
  readonly effectiveOn: LocalDate;
  readonly reason: string | null;
  readonly requestId: Id | null;
  readonly absenceId: Id | null;
  readonly reversesEntryId: Id | null;
  readonly recordedAt: string;
}

/** The ledger of a relationship (or one lot), oldest first: the explanation of every figure. */
export const ledger = defineQuery('time-off.ledger', async (ctx, input: { relationshipId: Id; lotId?: Id | null }): Promise<readonly LedgerEntryView[]> => {
  const relationship = await anchorsOf(ctx, input.relationshipId);
  const rows = await readEntries(ctx, 'hr', relationship.id, input.lotId ?? undefined);
  if (input.lotId && rows.length === 0) {
    const lots = await readLots(ctx, 'hr', relationship.id);
    if (!lots.some(lot => lot.id === input.lotId)) throw notFound('time_off_entitlement_lot');
  }
  return rows.map(row => ({
    id: row.id,
    lotId: row.lotId,
    kind: row.kind,
    quantity: row.quantity,
    effectiveOn: row.effectiveOn,
    reason: row.reason,
    requestId: row.requestId,
    absenceId: row.absenceId,
    reversesEntryId: row.reversesEntryId,
    recordedAt: row.createdAt,
  }));
});
