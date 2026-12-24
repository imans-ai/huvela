/**
 * The hour-bank position (ADR 0043): posted lots and entries, reservations, and a projection from
 * the open Time Sheet's current Day Results, each labelled, never mixed.
 *
 * - `bankPosition(ctx, { relationshipId, date })` (`hourBank.position`): the stable read time off and
 *   the other groups bind to; no access projection (the caller decided access for its subject).
 * - `myHourBank(ctx, { relationshipId? })`: the worker's own position and history (self rule).
 * - `hourBankOf(ctx, { relationshipId, lens })`: a report's (manager) or anyone's in the specialist's
 *   population.
 * - `hourBankOverview(ctx, { legalEntityId?, expiringWithinDays? })`: the specialist's table of
 *   balances and lots expiring soon.
 */
import { and, asc, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { type Instant, LocalDate, TimeZone, today } from '../../../kernel/time';
import { sheetDays } from '../closing/adapters';
import { openSheetRange } from '../closing/sheets';
import { bankFeed, treatmentDebits } from './debits';
import { credit, spendable } from './domain/ledger';
import { hourBankEntryKind, hourBankLotKind } from './kinds';
import { nextExpiry } from './posting';
import {
  type BankModality, type EntryDirection, type EntryKind, type ReservationState, worktimeHourBankEntry, worktimeHourBankLot,
  worktimeHourBankPlan, worktimeHourBankReservation,
} from './schema';
import { loadLedger, positionOf } from './store';
import { authorizeTime, enrolledPlan, readTimeRows, relationshipSubject } from './shared';

export interface LotView {
  readonly id: Id;
  readonly earnedOn: LocalDate;
  readonly expiresOn: LocalDate;
  readonly creditedSeconds: number;
  readonly remainingSeconds: number;
  readonly expired: boolean;
  readonly premiumRate: string | null;
  readonly needsReview: boolean;
  readonly source: string;
}

export interface EntryView {
  readonly id: Id;
  readonly kind: EntryKind;
  readonly direction: EntryDirection;
  readonly seconds: number;
  readonly postedOn: LocalDate;
  readonly postedAt: Instant;
  readonly sheetId: Id | null;
  readonly reversesEntryId: Id | null;
  readonly note: string | null;
}

export interface BankPositionView {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly enrolment: { readonly planVersionId: Id; readonly planName: string | null; readonly modality: BankModality | null; readonly negativeMaxSeconds: number } | null;
  /** What is posted: always a sum of entries. */
  readonly posted: { readonly balanceSeconds: number; readonly debtSeconds: number; readonly lots: readonly LotView[] };
  readonly reservations: readonly { readonly id: Id; readonly startsOn: LocalDate; readonly endsOn: LocalDate; readonly seconds: number; readonly sourceRef: string; readonly state: ReservationState }[];
  /** From the open sheet's current results; not posted, may change. */
  readonly projection: { readonly from: LocalDate | null; readonly to: LocalDate | null; readonly creditSeconds: number; readonly debitSeconds: number };
  /** Posted balance + projection − active reservations + the negative floor: what a reservation may take. */
  readonly availableSeconds: number;
  readonly nextExpiry: LocalDate | null;
}

export async function computePosition(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate }): Promise<BankPositionView> {
  const date = LocalDate.parse(input.date);
  const ledger = await loadLedger(ctx, input.relationshipId);
  const posted = positionOf(ledger, date);
  const reservations = await ctx.tx.select().from(worktimeHourBankReservation)
    .where(and(eq(worktimeHourBankReservation.organizationId, ctx.organization.id), eq(worktimeHourBankReservation.relationshipId, input.relationshipId), eq(worktimeHourBankReservation.state, 'active')))
    .orderBy(asc(worktimeHourBankReservation.startsOn));
  const subject = await relationshipSubject(ctx, input.relationshipId);
  const plan = await enrolledPlan(ctx, { relationshipId: input.relationshipId, date }, subject.legalEntityId);
  const [planRow] = plan
    ? await ctx.tx.select({ name: worktimeHourBankPlan.name }).from(worktimeHourBankPlan).where(and(eq(worktimeHourBankPlan.organizationId, ctx.organization.id), eq(worktimeHourBankPlan.id, plan.planId)))
    : [];

  let projection = { from: null as LocalDate | null, to: null as LocalDate | null, creditSeconds: 0, debitSeconds: 0 };
  const range = await openSheetRange(ctx, { relationshipId: input.relationshipId, date });
  if (range && plan) {
    const to = LocalDate.min(range.endsOn, date);
    const days = await sheetDays(ctx, { relationshipIds: [input.relationshipId], from: range.startsOn, to });
    const debitOf = await treatmentDebits(ctx, { relationshipId: input.relationshipId, startsOn: range.startsOn, endsOn: to });
    let creditSeconds = 0;
    let debitSeconds = 0;
    for (const day of days) {
      let creditedToday = 0;
      for (const slice of day.overtime) {
        if (slice.destination !== 'bank' || !bankFeed(slice.kind) || plan.feeds[slice.kind] !== 'bank') continue;
        const earned = credit({ workedSeconds: slice.seconds, factor: plan.creditFactor, dailyCreditMaxSeconds: plan.dailyCreditMaxSeconds, alreadyCreditedToday: creditedToday });
        const room = plan.balanceMaxSeconds === null ? earned.credited : Math.max(0, plan.balanceMaxSeconds - spendable(posted) - creditSeconds + debitSeconds);
        const added = Math.min(earned.credited, room);
        creditedToday += added;
        creditSeconds += added;
      }
      debitSeconds += debitOf(day);
    }
    projection = { from: range.startsOn, to, creditSeconds, debitSeconds };
  }
  const reserved = reservations.reduce((sum, row) => sum + row.seconds, 0);
  const floor = plan?.negativeMaxSeconds ?? 0;
  const lotRows = new Map(ledger.lots.map(row => [row.id, row]));
  return {
    relationshipId: input.relationshipId,
    date,
    enrolment: plan ? { planVersionId: plan.id, planName: planRow?.name ?? null, modality: plan.modality, negativeMaxSeconds: floor } : null,
    posted: {
      balanceSeconds: posted.balanceSeconds,
      debtSeconds: posted.debtSeconds,
      lots: posted.lots.map((lot) => {
        const row = lotRows.get(lot.id as Id);
        return {
          id: lot.id as Id,
          earnedOn: lot.earnedOn,
          expiresOn: lot.expiresOn,
          creditedSeconds: lot.creditedSeconds,
          remainingSeconds: lot.remainingSeconds,
          expired: lot.expired,
          premiumRate: row?.premiumRate ?? null,
          needsReview: row?.needsReview ?? false,
          source: row?.source ?? 'time_sheet',
        };
      }),
    },
    reservations: reservations.map(row => ({ id: row.id, startsOn: row.startsOn, endsOn: row.endsOn, seconds: row.seconds, sourceRef: row.sourceRef, state: row.state })),
    projection,
    availableSeconds: Math.max(0, spendable(posted) + projection.creditSeconds - projection.debitSeconds - reserved),
    nextExpiry: nextExpiry(posted.lots, date),
  };
}

/** `hourBank.position`: the stable read (no access projection; the caller decided access). */
export const bankPosition = defineQuery('worktime.hourBankPosition', computePosition);

export interface BankHistoryView extends BankPositionView {
  readonly entries: readonly EntryView[];
}

async function withHistory(ctx: OperationContext, position: BankPositionView, capability: 'huvela.self.use' | 'huvela.team.use' | 'huvela.time.view'): Promise<BankHistoryView> {
  // The history goes through the access module, which writes the access log for this read.
  const rows = await readTimeRows<typeof worktimeHourBankEntry.$inferSelect>(ctx, {
    capability,
    subjectKind: hourBankEntryKind,
    table: worktimeHourBankEntry,
    filter: eq(worktimeHourBankEntry.relationshipId, position.relationshipId),
    orderBy: [desc(worktimeHourBankEntry.postedOn), desc(worktimeHourBankEntry.postedAt)],
    limit: 200,
  });
  return {
    ...position,
    entries: rows.flatMap(row => row.kind && row.direction && row.postedOn && row.postedAt
      ? [{
          id: row.id,
          kind: row.kind,
          direction: row.direction,
          seconds: row.seconds ?? 0,
          postedOn: row.postedOn,
          postedAt: row.postedAt,
          sheetId: row.sheetId ?? null,
          reversesEntryId: row.reversesEntryId ?? null,
          note: row.note ?? null,
        }]
      : []),
  };
}

/** The worker's own bank: one relationship (or the only one), today in the Legal Entity's zone. */
export const myHourBank = defineQuery('worktime.myHourBank', async (ctx, input: { relationshipId?: Id }): Promise<{ linked: boolean; relationships: readonly Id[]; bank: BankHistoryView | null }> => {
  const me = await linkedPersonOf(ctx);
  if (me === null) return { linked: false, relationships: [], bank: null };
  const own = await people(ctx).relationshipsOf(ctx, { personId: me, on: today(ctx.clock, TimeZone.utc) });
  const chosen = input.relationshipId ? own.find(item => item.relationshipId === input.relationshipId) : own[0];
  if (!chosen) return { linked: true, relationships: own.map(item => item.relationshipId), bank: null };
  const subject = await relationshipSubject(ctx, chosen.relationshipId);
  await authorizeTime(ctx, subject, 'huvela.self.use');
  const zone = (await getLegalEntity(ctx, { id: subject.legalEntityId })).timeZone;
  const position = await computePosition(ctx, { relationshipId: subject.relationshipId, date: today(ctx.clock, zone) });
  return { linked: true, relationships: own.map(item => item.relationshipId), bank: await withHistory(ctx, position, 'huvela.self.use') };
});

/** A relationship's bank for a manager (`team`) or a time specialist (`time`). */
export const hourBankOf = defineQuery('worktime.hourBankOf', async (ctx, input: { relationshipId: Id; lens: 'team' | 'time' }): Promise<BankHistoryView> => {
  const subject = await relationshipSubject(ctx, input.relationshipId);
  const capability = input.lens === 'team' ? 'huvela.team.use' : 'huvela.time.view';
  await authorizeTime(ctx, subject, capability);
  const zone = (await getLegalEntity(ctx, { id: subject.legalEntityId })).timeZone;
  const position = await computePosition(ctx, { relationshipId: subject.relationshipId, date: today(ctx.clock, zone) });
  return withHistory(ctx, position, capability);
});

export interface OverviewRow {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly name: string | null;
  readonly balanceSeconds: number;
  readonly expiringSeconds: number;
  readonly nextExpiry: LocalDate | null;
  readonly needsReview: boolean;
}

/** Balances and soon-expiring lots of everyone in the specialist's population with a ledger. */
export const hourBankOverview = defineQuery('worktime.hourBankOverview', async (ctx, input: { legalEntityId?: Id; expiringWithinDays?: number }): Promise<readonly OverviewRow[]> => {
  const lots = await readTimeRows<typeof worktimeHourBankLot.$inferSelect>(ctx, {
    capability: 'huvela.time.view',
    subjectKind: hourBankLotKind,
    table: worktimeHourBankLot,
    filter: input.legalEntityId ? eq(worktimeHourBankLot.legalEntityId, input.legalEntityId) : undefined,
    orderBy: [asc(worktimeHourBankLot.relationshipId)],
    limit: 5000,
  });
  const visible = lots.filter(row => row.accessHidden.length === 0);
  const relationshipIds = [...new Set(visible.flatMap(row => row.relationshipId ? [row.relationshipId] : []))];
  if (relationshipIds.length === 0) return [];
  const within = input.expiringWithinDays ?? 30;
  const rows: OverviewRow[] = [];
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(visible.flatMap(row => row.personId ? [row.personId] : []))], purpose: 'everyday' });
  for (const relationshipId of relationshipIds) {
    const first = visible.find(row => row.relationshipId === relationshipId);
    if (!first?.legalEntityId || !first.personId) continue;
    const zone = (await getLegalEntity(ctx, { id: first.legalEntityId })).timeZone;
    const on = today(ctx.clock, zone);
    const position = positionOf(await loadLedger(ctx, relationshipId), on);
    const horizon = LocalDate.addDays(on, within);
    rows.push({
      relationshipId,
      personId: first.personId,
      legalEntityId: first.legalEntityId,
      name: names.get(first.personId) ?? null,
      balanceSeconds: position.balanceSeconds,
      expiringSeconds: position.lots.filter(lot => !lot.expired && lot.expiresOn <= horizon).reduce((sum, lot) => sum + lot.remainingSeconds, 0),
      nextExpiry: nextExpiry(position.lots, on),
      needsReview: lots.some(row => row.relationshipId === relationshipId && row.needsReview),
    });
  }
  return rows;
});

/** Entries a sheet version posted, for the statement and the hand-off. */
export async function entriesOfSheet(ctx: OperationContext, sheetIds: readonly Id[]): Promise<EntryView[]> {
  if (sheetIds.length === 0) return [];
  const rows = await ctx.tx.select().from(worktimeHourBankEntry)
    .where(and(eq(worktimeHourBankEntry.organizationId, ctx.organization.id), inArray(worktimeHourBankEntry.sheetId, [...sheetIds])))
    .orderBy(asc(worktimeHourBankEntry.postedOn));
  return rows.map(row => ({
    id: row.id, kind: row.kind, direction: row.direction, seconds: row.seconds, postedOn: row.postedOn, postedAt: row.postedAt, sheetId: row.sheetId, reversesEntryId: row.reversesEntryId, note: row.note,
  }));
}

/** Lots of a relationship earned in `[from, to]`, for the statement. */
export async function lotsEarned(ctx: OperationContext, relationshipId: Id, from: LocalDate, to: LocalDate) {
  return ctx.tx.select().from(worktimeHourBankLot)
    .where(and(eq(worktimeHourBankLot.organizationId, ctx.organization.id), eq(worktimeHourBankLot.relationshipId, relationshipId), gte(worktimeHourBankLot.earnedOn, from), lte(worktimeHourBankLot.earnedOn, to)));
}
