/**
 * The hour-bank ledger as pure functions (ADR 0043: immutable credit and debit entries consumed
 * first-in-first-out by expiry).
 *
 * The balance is always a sum of entries (`in` minus `out`). Lots carry the expiry: a lot's
 * remainder is its credited seconds minus every allocation to it; a lot past its expiry date
 * accepts no allocation. What an `out` movement could not take from lots is debt; a later credit
 * repays debt before it is free (an allocation of the new lot to its own credit entry); a
 * forgiveness or a reversal of a debit is an `in` entry without a lot.
 *
 * Invariant: `balance = Σ lot remainders − debt`.
 */
import { LocalDate } from '../../../../kernel/time';
import type { EntryDirection, EntryKind } from '../schema';

export interface LedgerLot {
  readonly id: string;
  readonly earnedOn: LocalDate;
  readonly expiresOn: LocalDate;
  readonly creditedSeconds: number;
}

export interface LedgerEntry {
  readonly id: string;
  readonly kind: EntryKind;
  readonly direction: EntryDirection;
  readonly seconds: number;
  readonly lotId: string | null;
  readonly reversesEntryId: string | null;
}

export interface LedgerAllocation {
  readonly entryId: string;
  readonly lotId: string;
  readonly seconds: number;
}

export interface LotPosition extends LedgerLot {
  readonly remainingSeconds: number;
  readonly expired: boolean;
}

export interface Position {
  readonly balanceSeconds: number;
  readonly debtSeconds: number;
  readonly lots: readonly LotPosition[];
}

/** First-expiring-first, then the earliest earned, then the id: the order lots are consumed in. */
export function consumptionOrder(a: LedgerLot, b: LedgerLot): number {
  if (a.expiresOn !== b.expiresOn) return a.expiresOn < b.expiresOn ? -1 : 1;
  if (a.earnedOn !== b.earnedOn) return a.earnedOn < b.earnedOn ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Each lot's remainder after every allocation. */
export function remainders(lots: readonly LedgerLot[], allocations: readonly LedgerAllocation[]): Map<string, number> {
  const left = new Map(lots.map(lot => [lot.id, lot.creditedSeconds]));
  for (const allocation of allocations) {
    const current = left.get(allocation.lotId);
    if (current !== undefined) left.set(allocation.lotId, current - allocation.seconds);
  }
  return left;
}

/** The position on a date: the balance, the debt and each lot's remainder (expired lots flagged). */
export function position(input: { lots: readonly LedgerLot[]; entries: readonly LedgerEntry[]; allocations: readonly LedgerAllocation[]; on: LocalDate }): Position {
  const left = remainders(input.lots, input.allocations);
  const allocated = new Map<string, number>();
  for (const allocation of input.allocations) allocated.set(allocation.entryId, (allocated.get(allocation.entryId) ?? 0) + allocation.seconds);
  let balance = 0;
  let debt = 0;
  for (const entry of input.entries) {
    const taken = allocated.get(entry.id) ?? 0;
    if (entry.direction === 'in') {
      balance += entry.seconds;
      debt -= entry.lotId === null ? entry.seconds + taken : taken;
    }
    else {
      balance -= entry.seconds;
      debt += entry.seconds - taken;
    }
  }
  return {
    balanceSeconds: balance,
    debtSeconds: Math.max(0, debt),
    lots: [...input.lots].sort(consumptionOrder).map(lot => ({
      ...lot,
      remainingSeconds: left.get(lot.id) ?? 0,
      expired: lot.expiresOn < input.on,
    })),
  };
}

/**
 * How an `out` movement of `seconds` on `on` is taken from the lots: first-expiring-first, only
 * from lots not expired on that date and with a remainder. What no lot covers is `uncovered`.
 */
export function allocate(lots: readonly LotPosition[], seconds: number, on: LocalDate): { allocations: { lotId: string; seconds: number }[]; uncovered: number } {
  const allocations: { lotId: string; seconds: number }[] = [];
  let left = seconds;
  for (const lot of [...lots].sort(consumptionOrder)) {
    if (left <= 0) break;
    if (lot.earnedOn > on || lot.expiresOn < on || lot.remainingSeconds <= 0) continue;
    const take = Math.min(left, lot.remainingSeconds);
    allocations.push({ lotId: lot.id, seconds: take });
    left -= take;
  }
  return { allocations, uncovered: left };
}

export function spendable(position: Position): number {
  return position.lots.filter(lot => !lot.expired).reduce((total, lot) => total + lot.remainingSeconds, -position.debtSeconds);
}

/**
 * How much of a debit the bank may post: down to the plan's negative floor (`negativeMax`, zero by
 * default). Beyond it, missing time is a deficit, not bank debt (finding `bank_shortfall`).
 */
export function postableDebit(input: { balanceSeconds: number; debitSeconds: number; negativeMaxSeconds: number }): { posted: number; shortfall: number } {
  const room = Math.max(0, input.balanceSeconds + input.negativeMaxSeconds);
  const posted = Math.min(input.debitSeconds, room);
  return { posted, shortfall: input.debitSeconds - posted };
}

/** Parses a decimal text into a fraction `{ numerator, denominator }` exactly (`"1.5"` → 3/2). */
export function parseFactor(text: string): { numerator: number; denominator: number } {
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(text.trim());
  if (!match) throw new TypeError(`A credit factor is a decimal such as "1" or "1.5", not "${text}"`);
  const decimals = match[2] ?? '';
  const denominator = 10 ** decimals.length;
  return { numerator: Number(`${match[1]}${decimals}`), denominator };
}

/**
 * Credited seconds for worked overtime seconds: the factor applied exactly, rounded down to the
 * second, then capped by the daily credit maximum. What the cap leaves out goes to pay.
 */
export function credit(input: { workedSeconds: number; factor: string; dailyCreditMaxSeconds: number | null; alreadyCreditedToday: number }): { credited: number; toPaySeconds: number } {
  const { numerator, denominator } = parseFactor(input.factor);
  const full = Math.floor((input.workedSeconds * numerator) / denominator);
  if (full === 0) return { credited: 0, toPaySeconds: input.workedSeconds };
  if (input.dailyCreditMaxSeconds === null) return { credited: full, toPaySeconds: 0 };
  const room = Math.max(0, input.dailyCreditMaxSeconds - input.alreadyCreditedToday);
  const credited = Math.min(full, room);
  // The worked seconds behind what was not credited are paid as overtime.
  const notCredited = full - credited;
  const toPaySeconds = full === 0 ? 0 : Math.round((notCredited * input.workedSeconds) / full);
  return { credited, toPaySeconds };
}

/**
 * The expiry date of a lot earned on a date under a window of months: the day before the same day
 * `months` later (six months from 10 March is 9 September); a same-period plan's lots expire with
 * the period that earned them.
 */
export function expiryOf(earnedOn: LocalDate, months: number, periodEnd: LocalDate | null): LocalDate {
  if (periodEnd !== null) return periodEnd;
  return LocalDate.addDays(LocalDate.addMonths(earnedOn, months), -1);
}

/** Lots that expire on or before a date and still have a remainder: paid out at that closing. */
export function expiring(lots: readonly LotPosition[], through: LocalDate): LotPosition[] {
  return lots.filter(lot => lot.expiresOn <= through && lot.remainingSeconds > 0);
}
