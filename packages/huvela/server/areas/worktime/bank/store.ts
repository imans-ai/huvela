/**
 * The hour-bank ledger in the database: loading a relationship's lots, entries and allocations,
 * and appending movements (never updating or deleting one). Internal to the `bank` group; the
 * posting at closing, manual entries and reads build on it.
 */
import { and, asc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { reportWrite } from '../../../kernel/periods';
import { LocalDate } from '../../../kernel/time';
import { actorId } from '../treatment/shared';
import { type LedgerAllocation, type LedgerEntry, type LedgerLot, type Position, allocate, position } from './domain/ledger';
import { hourBankPosted } from './events';
import { hourBankEntryKind, hourBankStream } from './kinds';
import {
  type EntryDirection, type EntryKind, type LotSource, worktimeHourBankAllocation, worktimeHourBankEntry, worktimeHourBankLot,
} from './schema';

export type LotRow = typeof worktimeHourBankLot.$inferSelect;
export type EntryRow = typeof worktimeHourBankEntry.$inferSelect;
export type AllocationRow = typeof worktimeHourBankAllocation.$inferSelect;

export interface Ledger {
  readonly lots: readonly LotRow[];
  readonly entries: readonly EntryRow[];
  readonly allocations: readonly AllocationRow[];
}

/** Everything of one relationship's ledger, oldest first. */
export async function loadLedger(ctx: OperationContext, relationshipId: Id): Promise<Ledger> {
  const org = ctx.organization.id;
  const lots = await ctx.tx.select().from(worktimeHourBankLot)
    .where(and(eq(worktimeHourBankLot.organizationId, org), eq(worktimeHourBankLot.relationshipId, relationshipId)))
    .orderBy(asc(worktimeHourBankLot.earnedOn), asc(worktimeHourBankLot.id));
  const entries = await ctx.tx.select().from(worktimeHourBankEntry)
    .where(and(eq(worktimeHourBankEntry.organizationId, org), eq(worktimeHourBankEntry.relationshipId, relationshipId)))
    .orderBy(asc(worktimeHourBankEntry.postedAt), asc(worktimeHourBankEntry.id));
  const allocations = await ctx.tx.select().from(worktimeHourBankAllocation)
    .where(and(eq(worktimeHourBankAllocation.organizationId, org), eq(worktimeHourBankAllocation.relationshipId, relationshipId)));
  return { lots, entries, allocations };
}

export const asLots = (rows: readonly LotRow[]): LedgerLot[] => rows.map(row => ({ id: row.id, earnedOn: row.earnedOn, expiresOn: row.expiresOn, creditedSeconds: row.creditedSeconds }));
export const asEntries = (rows: readonly EntryRow[]): LedgerEntry[] => rows.map(row => ({
  id: row.id, kind: row.kind, direction: row.direction, seconds: row.seconds, lotId: row.lotId, reversesEntryId: row.reversesEntryId,
}));
export const asAllocations = (rows: readonly AllocationRow[]): LedgerAllocation[] => rows.map(row => ({ entryId: row.entryId, lotId: row.lotId, seconds: row.seconds }));

/** The position of a loaded ledger on a date. */
export function positionOf(ledger: Ledger, on: LocalDate): Position {
  const entries = ledger.entries.filter(entry => entry.postedOn <= on);
  const ids = new Set(entries.map(entry => entry.id));
  return position({ lots: asLots(ledger.lots.filter(lot => lot.earnedOn <= on)), entries: asEntries(entries), allocations: asAllocations(ledger.allocations.filter(allocation => ids.has(allocation.entryId))), on });
}

export interface Owner {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

/**
 * A ledger being written in one command: it keeps the rows in memory so that several movements in a
 * row (a sheet's credits, then its debits, then its expiries) see each other.
 */
export class LedgerWriter {
  #ledger: { lots: LotRow[]; entries: EntryRow[]; allocations: AllocationRow[] };
  readonly #ctx: CommandContext;
  readonly #owner: Owner;
  readonly #touched = new Set<LocalDate>();
  readonly #written: EntryRow[] = [];

  private constructor(ctx: CommandContext, owner: Owner, ledger: Ledger) {
    this.#ctx = ctx;
    this.#owner = owner;
    this.#ledger = { lots: [...ledger.lots], entries: [...ledger.entries], allocations: [...ledger.allocations] };
  }

  static async open(ctx: CommandContext, owner: Owner): Promise<LedgerWriter> {
    return new LedgerWriter(ctx, owner, await loadLedger(ctx, owner.relationshipId));
  }

  get ledger(): Ledger {
    return this.#ledger;
  }

  position(on: LocalDate): Position {
    return positionOf(this.#ledger, on);
  }

  /** A credit: a new lot and its `in` entry; the lot first repays debt. */
  async credit(input: {
    kind: Extract<EntryKind, 'credit' | 'opening_balance' | 'manual_entry'>;
    earnedOn: LocalDate;
    expiresOn: LocalDate;
    workedSeconds: number;
    creditedSeconds: number;
    planVersionId: Id | null;
    overtimeKind: string | null;
    premiumRate: string | null;
    premiumProvenance: Readonly<Record<string, unknown>> | null;
    source: LotSource;
    sourceId: Id | null;
    sourceResultId: Id | null;
    documentId: Id | null;
    needsReview?: boolean;
    sheetId: Id | null;
    manualRequestId?: Id | null;
    note?: string | null;
    postedOn: LocalDate;
  }): Promise<EntryRow> {
    const ctx = this.#ctx;
    const [lot] = await ctx.tx.insert(worktimeHourBankLot).values({
      organizationId: ctx.organization.id,
      ...this.#owner,
      planVersionId: input.planVersionId,
      earnedOn: input.earnedOn,
      expiresOn: input.expiresOn,
      workedSeconds: input.workedSeconds,
      creditedSeconds: input.creditedSeconds,
      overtimeKind: input.overtimeKind,
      premiumRate: input.premiumRate,
      premiumProvenance: input.premiumProvenance,
      source: input.source,
      sourceId: input.sourceId,
      sourceResultId: input.sourceResultId,
      documentId: input.documentId,
      needsReview: input.needsReview ?? false,
    }).returning();
    this.#ledger.lots.push(lot!);
    const debt = this.position(input.postedOn).debtSeconds;
    const entry = await this.#entry({
      kind: input.kind,
      direction: 'in',
      seconds: input.creditedSeconds,
      postedOn: input.postedOn,
      lotId: lot!.id,
      sheetId: input.sheetId,
      manualRequestId: input.manualRequestId ?? null,
      note: input.note ?? null,
    });
    const repay = Math.min(debt, input.creditedSeconds);
    if (repay > 0) await this.#allocate([{ lotId: lot!.id, seconds: repay }], entry.id);
    return entry;
  }

  /** An `out` movement taken from lots first-expiring-first; what no lot covers becomes debt. */
  async debit(input: {
    kind: Extract<EntryKind, 'debit' | 'settlement' | 'manual_entry'>;
    seconds: number;
    postedOn: LocalDate;
    sheetId: Id | null;
    manualRequestId?: Id | null;
    sourceRef?: string | null;
    note?: string | null;
  }): Promise<{ entry: EntryRow; uncovered: number }> {
    const lots = this.position(input.postedOn).lots;
    const plan = allocate(lots, input.seconds, input.postedOn);
    const entry = await this.#entry({
      kind: input.kind,
      direction: 'out',
      seconds: input.seconds,
      postedOn: input.postedOn,
      lotId: null,
      sheetId: input.sheetId,
      manualRequestId: input.manualRequestId ?? null,
      sourceRef: input.sourceRef ?? null,
      note: input.note ?? null,
    });
    await this.#allocate(plan.allocations, entry.id);
    return { entry, uncovered: plan.uncovered };
  }

  /** The payout of one lot's remainder at its expiry. */
  async expire(lotId: Id, seconds: number, postedOn: LocalDate, sheetId: Id | null): Promise<EntryRow> {
    const entry = await this.#entry({ kind: 'expiry_payout', direction: 'out', seconds, postedOn, lotId: null, sheetId, manualRequestId: null, note: null });
    await this.#allocate([{ lotId, seconds }], entry.id);
    return entry;
  }

  /** A forgiveness of debt at termination: an `in` entry without a lot. */
  async forgive(seconds: number, postedOn: LocalDate, sheetId: Id | null, note: string): Promise<EntryRow> {
    return this.#entry({ kind: 'settlement', direction: 'in', seconds, postedOn, lotId: null, sheetId, manualRequestId: null, note });
  }

  /**
   * Reverses an entry: the opposite direction, the same seconds, its allocations given back (a
   * reversed credit takes what is left of its lot). Never deletes anything.
   */
  async reverse(entryId: Id, input: { postedOn: LocalDate; sheetId: Id | null; manualRequestId?: Id | null; note: string }): Promise<EntryRow> {
    const original = this.#ledger.entries.find(entry => entry.id === entryId);
    if (!original) throw new TypeError(`hour bank: no entry ${entryId} to reverse`);
    const direction: EntryDirection = original.direction === 'in' ? 'out' : 'in';
    const entry = await this.#entry({
      kind: 'reversal',
      direction,
      seconds: original.seconds,
      postedOn: input.postedOn,
      lotId: null,
      sheetId: input.sheetId,
      manualRequestId: input.manualRequestId ?? null,
      note: input.note,
      reversesEntryId: original.id,
    });
    if (original.direction === 'out') {
      const given = this.#ledger.allocations.filter(allocation => allocation.entryId === original.id);
      await this.#allocate(given.map(allocation => ({ lotId: allocation.lotId, seconds: -allocation.seconds })), entry.id);
    }
    else if (original.lotId !== null) {
      const left = this.position(input.postedOn).lots.find(lot => lot.id === original.lotId)?.remainingSeconds ?? 0;
      if (left > 0) await this.#allocate([{ lotId: original.lotId, seconds: left }], entry.id);
    }
    return entry;
  }

  /** Whether an entry was already reversed. */
  isReversed(entryId: Id): boolean {
    return this.#ledger.entries.some(entry => entry.reversesEntryId === entryId);
  }

  /** Reports the ledger's change to the `periods` kernel and announces it, once per command. */
  async announce(sheetId: Id | null): Promise<void> {
    const dates = [...this.#touched].sort();
    if (dates.length === 0) return;
    const from = dates[0]!;
    const to = LocalDate.addDays(dates.at(-1)!, 1);
    await reportWrite(this.#ctx, {
      stream: hourBankStream.name,
      subjectId: this.#owner.relationshipId,
      from,
      to,
      cause: { kind: 'hour_bank_entry', id: this.#ledger.entries.at(-1)!.id },
    });
    await publish(this.#ctx, hourBankPosted, {
      subject: { kind: hourBankEntryKind, id: this.#ledger.entries.at(-1)!.id },
      legalEntityId: this.#owner.legalEntityId,
      data: { relationshipId: this.#owner.relationshipId, sheetId, from, to: dates.at(-1)! },
    });
    for (const entry of this.#written) {
      const lot = entry.lotId && this.#ledger.lots.find(row => row.id === entry.lotId);
      const allocations = this.#ledger.allocations.filter(row => row.entryId === entry.id);
      await recordAuditEvent(this.#ctx, {
        action: 'worktime.hour_bank.entry_recorded',
        subject: { kind: hourBankEntryKind, id: entry.id, personId: this.#owner.personId, employmentRelationshipId: this.#owner.relationshipId, legalEntityId: this.#owner.legalEntityId },
        changes: [
          { table: worktimeHourBankEntry, id: entry.id, fields: [worktimeHourBankEntry.kind, worktimeHourBankEntry.seconds] },
          ...(lot ? [{ table: worktimeHourBankLot, id: lot.id, fields: [worktimeHourBankLot.creditedSeconds, worktimeHourBankLot.expiresOn] }] : []),
          ...allocations.map(row => ({ table: worktimeHourBankAllocation, id: row.id, fields: [worktimeHourBankAllocation.seconds] })),
        ],
      });
    }
    this.#written.length = 0;
    this.#touched.clear();
  }

  async #entry(input: {
    kind: EntryKind;
    direction: EntryDirection;
    seconds: number;
    postedOn: LocalDate;
    lotId: Id | null;
    sheetId: Id | null;
    manualRequestId: Id | null;
    sourceRef?: string | null;
    note: string | null;
    reversesEntryId?: Id | null;
  }): Promise<EntryRow> {
    const ctx = this.#ctx;
    const [entry] = await ctx.tx.insert(worktimeHourBankEntry).values({
      organizationId: ctx.organization.id,
      ...this.#owner,
      kind: input.kind,
      direction: input.direction,
      seconds: input.seconds,
      postedOn: input.postedOn,
      lotId: input.lotId,
      sheetId: input.sheetId,
      manualRequestId: input.manualRequestId,
      reversesEntryId: input.reversesEntryId ?? null,
      sourceRef: input.sourceRef ?? null,
      note: input.note,
      postedAt: ctx.clock.now(),
      postedBy: actorId(ctx),
    }).returning();
    this.#ledger.entries.push(entry!);
    this.#written.push(entry!);
    this.#touched.add(input.postedOn);
    return entry!;
  }

  async #allocate(allocations: readonly { lotId: string; seconds: number }[], entryId: Id): Promise<void> {
    const rows = allocations.filter(allocation => allocation.seconds !== 0);
    if (rows.length === 0) return;
    const ctx = this.#ctx;
    const inserted = await ctx.tx.insert(worktimeHourBankAllocation).values(rows.map(allocation => ({
      organizationId: ctx.organization.id,
      relationshipId: this.#owner.relationshipId,
      entryId,
      lotId: allocation.lotId as Id,
      seconds: allocation.seconds,
    }))).returning();
    this.#ledger.allocations.push(...inserted);
  }
}
