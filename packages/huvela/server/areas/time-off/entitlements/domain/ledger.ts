/**
 * The balance as a derivation (ADR 0031): Entitlement Lots plus an append-only, signed ledger.
 * Nothing here is a stored counter: every figure of the balance read is computed from the entries
 * and the active reservations.
 *
 * - Per lot: earned, taken (consumption up to the date), scheduled (consumption after it), sold,
 *   expired, reserved by pending requests, and available (`balance − reserved` while the lot is
 *   usable).
 * - Allocation takes the lot whose deadline comes first (`use_by`, or the expiry if earlier), then
 *   the oldest; one quantity may draw on several lots. A shortfall is allowed only down to the
 *   policy's negative limit, and lands on the latest lot.
 */
import { LocalDate } from '../../../../kernel/time';
import { Quantity } from './quantity';

export const LEDGER_KINDS = [
  'grant', 'accrual', 'consumption', 'expiry', 'carry_over', 'adjustment', 'cash_out', 'reversal', 'regime_adjustment', 'opening',
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const LOT_STATES = ['accruing', 'vested', 'forfeited', 'expired', 'closed', 'needs_review'] as const;
export type LotState = (typeof LOT_STATES)[number];

export const LOT_SOURCES = ['policy', 'regime', 'opening', 'manual'] as const;
export type LotSource = (typeof LOT_SOURCES)[number];

export interface LedgerFacts {
  readonly kind: LedgerKind;
  readonly quantity: Quantity;
  readonly effectiveOn: LocalDate;
}

export interface LotFacts {
  readonly id: string;
  readonly state: LotState;
  readonly earnFrom: LocalDate;
  readonly availableFrom: LocalDate;
  readonly useBy: LocalDate | null;
  /** The first day the lot can no longer be used; `null`: it does not expire. */
  readonly expiresOn: LocalDate | null;
  readonly entries: readonly LedgerFacts[];
  /** Active reservations of pending requests. */
  readonly reserved: Quantity;
}

export interface LotFigures {
  readonly earned: Quantity;
  readonly taken: Quantity;
  readonly scheduled: Quantity;
  readonly sold: Quantity;
  readonly expired: Quantity;
  readonly balance: Quantity;
  readonly reserved: Quantity;
  readonly available: Quantity;
  readonly usable: boolean;
}

const EARNING: readonly LedgerKind[] = ['grant', 'accrual', 'opening', 'regime_adjustment', 'adjustment'];
const USING: readonly LedgerKind[] = ['consumption', 'reversal'];

/** Whether a lot can be drawn on for a date. */
export function usableOn(lot: Pick<LotFacts, 'state' | 'availableFrom' | 'expiresOn'>, on: LocalDate): boolean {
  if (lot.state !== 'vested' && lot.state !== 'accruing') return false;
  if (LocalDate.compare(lot.availableFrom, on) > 0) return false;
  return lot.expiresOn === null || LocalDate.compare(on, lot.expiresOn) < 0;
}

/** The figures of one lot as of a date. */
export function figuresOf(lot: LotFacts, asOf: LocalDate): LotFigures {
  const sum = (filter: (entry: LedgerFacts) => boolean) => Quantity.sum(lot.entries.filter(filter).map(entry => entry.quantity));
  const earned = sum(entry => EARNING.includes(entry.kind) || (entry.kind === 'carry_over' && Quantity.isPositive(entry.quantity)));
  const taken = Quantity.negate(sum(entry => USING.includes(entry.kind) && LocalDate.compare(entry.effectiveOn, asOf) <= 0));
  const scheduled = Quantity.negate(sum(entry => USING.includes(entry.kind) && LocalDate.compare(entry.effectiveOn, asOf) > 0));
  const sold = Quantity.negate(sum(entry => entry.kind === 'cash_out'));
  const expired = Quantity.negate(sum(entry => entry.kind === 'expiry' || (entry.kind === 'carry_over' && Quantity.isNegative(entry.quantity))));
  const balance = sum(() => true);
  const usable = usableOn(lot, asOf) || (lot.state !== 'forfeited' && lot.state !== 'expired' && lot.state !== 'closed' && LocalDate.compare(lot.availableFrom, asOf) > 0);
  const available = usable ? Quantity.minus(balance, lot.reserved) : Quantity.zero;
  return { earned, taken, scheduled, sold, expired, balance, reserved: lot.reserved, available, usable };
}

/** The totals of several lots' figures. */
export function totalOf(figures: readonly LotFigures[]): Omit<LotFigures, 'usable'> {
  const add = (pick: (item: LotFigures) => Quantity) => Quantity.sum(figures.map(pick));
  return {
    earned: add(item => item.earned),
    taken: add(item => item.taken),
    scheduled: add(item => item.scheduled),
    sold: add(item => item.sold),
    expired: add(item => item.expired),
    balance: add(item => item.balance),
    reserved: add(item => item.reserved),
    available: add(item => item.available),
  };
}

/** The date a lot must be used by: its `use_by`, or the day before it expires if that is earlier. */
export function deadlineOf(lot: Pick<LotFacts, 'useBy' | 'expiresOn'>): LocalDate | null {
  const lastUsable = lot.expiresOn ? LocalDate.addDays(lot.expiresOn, -1) : null;
  if (lot.useBy && lastUsable) return LocalDate.min(lot.useBy, lastUsable);
  return lot.useBy ?? lastUsable;
}

export interface Draw {
  readonly lotId: string;
  readonly quantity: Quantity;
}

export type Allocation
  = | { readonly state: 'allocated'; readonly draws: readonly Draw[]; readonly negative: Quantity; readonly available: Quantity }
    | { readonly state: 'shortfall'; readonly missing: Quantity; readonly available: Quantity };

/**
 * Draws a quantity from the lots usable on `on`, earliest deadline first, net of the reservations
 * the caller passes in each lot; `available` is what those lots hold free in all. A remainder beyond the lots goes negative on the
 * latest usable lot, up to `negativeLimit`; beyond that the answer is a shortfall.
 */
export function allocate(lots: readonly LotFacts[], quantity: Quantity, options: { on: LocalDate; negativeLimit: Quantity }): Allocation {
  const usable = lots.filter(lot => usableOn(lot, options.on));
  const ordered = [...usable].sort((a, b) => {
    const left = deadlineOf(a);
    const right = deadlineOf(b);
    if (left && right && left !== right) return LocalDate.compare(left, right);
    if (left && !right) return -1;
    if (!left && right) return 1;
    return LocalDate.compare(a.earnFrom, b.earnFrom);
  });
  const draws: Draw[] = [];
  let remaining = quantity;
  let available = Quantity.zero;
  for (const lot of ordered) {
    const free = Quantity.minus(Quantity.sum(lot.entries.map(entry => entry.quantity)), lot.reserved);
    if (!Quantity.isPositive(free)) continue;
    available = Quantity.plus(available, free);
    if (!Quantity.isPositive(remaining)) continue;
    const take = Quantity.min(free, remaining);
    draws.push({ lotId: lot.id, quantity: take });
    remaining = Quantity.minus(remaining, take);
  }
  if (!Quantity.isPositive(remaining)) return { state: 'allocated', draws, negative: Quantity.zero, available };
  const latest = ordered[ordered.length - 1];
  if (latest && Quantity.compare(remaining, options.negativeLimit) <= 0) {
    const existing = draws.find(draw => draw.lotId === latest.id);
    const merged = existing
      ? draws.map(draw => (draw === existing ? { lotId: draw.lotId, quantity: Quantity.plus(draw.quantity, remaining) } : draw))
      : [...draws, { lotId: latest.id, quantity: remaining }];
    return { state: 'allocated', draws: merged, negative: remaining, available };
  }
  return { state: 'shortfall', missing: remaining, available };
}
