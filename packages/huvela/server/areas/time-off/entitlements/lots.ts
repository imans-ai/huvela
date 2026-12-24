/**
 * The group's internal bookkeeping on lots and the ledger, called only by its own commands (which
 * authorize, lock and record the audit event): finding and creating a lot by its key, appending an
 * entry once per idempotency key, and loading a relationship's lots with their entries and active
 * reservations for the pure derivations of `domain/ledger.ts`.
 *
 * Two writers on one relationship's lots are serialised by locking its lot rows (a single-table
 * select, as Drizzle's `FOR UPDATE OF` names the table schema-qualified, which Postgres refuses).
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { DatasetPin } from '../../../kernel/country';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { actorName } from './actor';
import type { LedgerKind, LotFacts, LotSource, LotState } from './domain/ledger';
import { Quantity } from './domain/quantity';
import type { Unit } from './domain/units';
import { notFound } from './errors';
import { type LotBasis, timeOffEntitlementLot, timeOffLedgerEntry, timeOffLotReservation } from './schema';

export type LotRow = typeof timeOffEntitlementLot.$inferSelect;
export type EntryRow = typeof timeOffLedgerEntry.$inferSelect;

/** The anchors and span of a relationship, through the people port. */
export interface RelationshipAnchors {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
}

export async function anchorsOf(ctx: OperationContext, relationshipId: Id): Promise<RelationshipAnchors> {
  const facts = await people(ctx).employment(ctx, { relationshipId });
  if (!facts) throw notFound('employment_relationship');
  return { id: facts.relationshipId, personId: facts.personId, legalEntityId: facts.legalEntityId, start: facts.start, end: facts.end };
}

export interface LotInput {
  readonly relationship: RelationshipAnchors;
  readonly absenceTypeCode: string;
  readonly key: string;
  readonly source: LotSource;
  readonly earnFrom: LocalDate;
  readonly earnTo: LocalDate;
  readonly availableFrom: LocalDate;
  readonly useBy: LocalDate | null;
  readonly expiresOn: LocalDate | null;
  readonly unit: Unit;
  readonly state: LotState;
  readonly stateReason?: string | null;
  readonly basis?: LotBasis;
  readonly policyId?: Id | null;
  readonly policyVersionId?: Id | null;
  readonly regimeCode?: string | null;
  readonly regimeSequence?: number | null;
  readonly importRunId?: Id | null;
  readonly pins?: readonly DatasetPin[];
}

const sameDates = (row: LotRow, input: LotInput) => row.earnFrom === input.earnFrom && row.earnTo === input.earnTo && row.availableFrom === input.availableFrom
  && row.useBy === input.useBy && row.expiresOn === input.expiresOn && row.state === input.state && (row.stateReason ?? null) === (input.stateReason ?? null);

/**
 * The lot of a key, created when missing and brought in line when its dates or state moved (a
 * regime's period after a correction). `changed` says whether anything was written.
 */
export async function upsertLot(ctx: CommandContext, input: LotInput): Promise<{ lot: LotRow; created: boolean; changed: boolean }> {
  const [existing] = await ctx.tx.select().from(timeOffEntitlementLot)
    .where(and(
      eq(timeOffEntitlementLot.organizationId, ctx.organization.id),
      eq(timeOffEntitlementLot.relationshipId, input.relationship.id),
      eq(timeOffEntitlementLot.absenceTypeCode, input.absenceTypeCode),
      eq(timeOffEntitlementLot.key, input.key),
    ))
    .limit(1);
  const values = {
    earnFrom: input.earnFrom,
    earnTo: input.earnTo,
    availableFrom: input.availableFrom,
    useBy: input.useBy,
    expiresOn: input.expiresOn,
    state: input.state,
    stateReason: input.stateReason ?? null,
    ...(input.basis ? { basis: input.basis } : {}),
    ...(input.pins ? { pins: [...input.pins] } : {}),
    ...(input.policyVersionId ? { policyVersionId: input.policyVersionId } : {}),
  };
  if (existing) {
    if (sameDates(existing, input)) return { lot: existing, created: false, changed: false };
    const [updated] = await ctx.tx.update(timeOffEntitlementLot)
      .set({ ...values, version: existing.version + 1 })
      .where(and(eq(timeOffEntitlementLot.organizationId, ctx.organization.id), eq(timeOffEntitlementLot.id, existing.id)))
      .returning();
    return { lot: updated!, created: false, changed: true };
  }
  const [inserted] = await ctx.tx.insert(timeOffEntitlementLot).values({
    organizationId: ctx.organization.id,
    relationshipId: input.relationship.id,
    personId: input.relationship.personId,
    legalEntityId: input.relationship.legalEntityId,
    absenceTypeCode: input.absenceTypeCode,
    source: input.source,
    key: input.key,
    unit: input.unit,
    policyId: input.policyId ?? null,
    regimeCode: input.regimeCode ?? null,
    regimeSequence: input.regimeSequence ?? null,
    importRunId: input.importRunId ?? null,
    ...values,
  }).returning();
  return { lot: inserted!, created: true, changed: true };
}

export interface EntryInput {
  readonly lot: LotRow;
  readonly kind: LedgerKind;
  readonly quantity: Quantity;
  readonly effectiveOn: LocalDate;
  readonly reason?: string | null;
  readonly absenceId?: Id | null;
  readonly absenceSegmentId?: Id | null;
  readonly requestId?: Id | null;
  readonly reversesEntryId?: Id | null;
  readonly idempotencyKey?: string | null;
  readonly importRunId?: Id | null;
}

/** Appends one entry; with an idempotency key already posted, appends nothing and answers `null`. */
export async function appendEntry(ctx: CommandContext, input: EntryInput): Promise<EntryRow | null> {
  if (Quantity.isZero(input.quantity)) return null;
  const [row] = await ctx.tx.insert(timeOffLedgerEntry).values({
    organizationId: ctx.organization.id,
    lotId: input.lot.id,
    relationshipId: input.lot.relationshipId,
    personId: input.lot.personId,
    legalEntityId: input.lot.legalEntityId,
    kind: input.kind,
    quantity: input.quantity,
    effectiveOn: input.effectiveOn,
    reason: input.reason ?? null,
    absenceId: input.absenceId ?? null,
    absenceSegmentId: input.absenceSegmentId ?? null,
    requestId: input.requestId ?? null,
    reversesEntryId: input.reversesEntryId ?? null,
    idempotencyKey: input.idempotencyKey ?? null,
    importRunId: input.importRunId ?? null,
    recordedBy: actorName(ctx),
  }).onConflictDoNothing({ target: [timeOffLedgerEntry.organizationId, timeOffLedgerEntry.idempotencyKey] }).returning();
  return row ?? null;
}

/** Locks a relationship's lots for the rest of the transaction, so two requests cannot draw the same quantity. */
export async function lockLots(ctx: CommandContext, relationshipId: Id): Promise<void> {
  await ctx.tx.select({ id: timeOffEntitlementLot.id }).from(timeOffEntitlementLot)
    .where(and(eq(timeOffEntitlementLot.organizationId, ctx.organization.id), eq(timeOffEntitlementLot.relationshipId, relationshipId)))
    .for('update');
}

/** A relationship's lots of one type (or every type) with their entries and active reservations, for the derivations. */
export async function lotsWithEntries(ctx: OperationContext, input: { relationshipId: Id; absenceTypeCodes?: readonly string[]; excludeRequestId?: Id | null }): Promise<{ rows: LotRow[]; facts: LotFacts[]; entries: EntryRow[] }> {
  const conditions = [eq(timeOffEntitlementLot.organizationId, ctx.organization.id), eq(timeOffEntitlementLot.relationshipId, input.relationshipId)];
  if (input.absenceTypeCodes) conditions.push(inArray(timeOffEntitlementLot.absenceTypeCode, [...input.absenceTypeCodes]));
  const rows = await ctx.tx.select().from(timeOffEntitlementLot).where(and(...conditions)).orderBy(asc(timeOffEntitlementLot.earnFrom), asc(timeOffEntitlementLot.id));
  if (rows.length === 0) return { rows, facts: [], entries: [] };
  const ids = rows.map(row => row.id);
  const entries = await ctx.tx.select().from(timeOffLedgerEntry)
    .where(and(eq(timeOffLedgerEntry.organizationId, ctx.organization.id), inArray(timeOffLedgerEntry.lotId, ids)))
    .orderBy(asc(timeOffLedgerEntry.effectiveOn), asc(timeOffLedgerEntry.id));
  const reservations = await ctx.tx.select().from(timeOffLotReservation)
    .where(and(eq(timeOffLotReservation.organizationId, ctx.organization.id), inArray(timeOffLotReservation.lotId, ids), eq(timeOffLotReservation.state, 'active')));
  const facts = rows.map((row): LotFacts => ({
    id: row.id,
    state: row.state,
    earnFrom: row.earnFrom,
    availableFrom: row.availableFrom,
    useBy: row.useBy,
    expiresOn: row.expiresOn,
    entries: entries.filter(entry => entry.lotId === row.id).map(entry => ({ kind: entry.kind, quantity: entry.quantity, effectiveOn: entry.effectiveOn })),
    reserved: Quantity.sum(reservations.filter(item => item.lotId === row.id && item.requestId !== input.excludeRequestId).map(item => item.quantity)),
  }));
  return { rows, facts, entries };
}
