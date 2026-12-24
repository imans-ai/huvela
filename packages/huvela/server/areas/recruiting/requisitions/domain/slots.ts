/**
 * Slot accounting (ADR 0070): one authorised hire is a Requisition Slot, `pending` until its
 * revision is authorised, `authorised` (free), `reserved` while an offer is out, `consumed` by an
 * accepted offer, `withdrawn` when the requisition no longer needs it. These functions decide which
 * Slots move; the requisitions group applies them under the row locks and writes a Slot event for
 * every change.
 */
import type { Id } from '../../../../kernel/ids';

export const SLOT_STATES = ['pending', 'authorised', 'reserved', 'consumed', 'withdrawn'] as const;
export type SlotState = (typeof SLOT_STATES)[number];

export const SLOT_EVENT_KINDS = ['authorised', 'reserved', 'released', 'consumed', 'withdrawn'] as const;
export type SlotEventKind = (typeof SLOT_EVENT_KINDS)[number];

/** The most Slots one requisition holds. */
export const MAX_SLOTS = 200;

export interface SlotLike {
  readonly id: Id;
  readonly ordinal: number;
  readonly state: SlotState;
}

export interface SlotCounts {
  /** Every Slot not withdrawn: the headcount the requisition asks for or holds. */
  readonly live: number;
  readonly pending: number;
  /** Authorised and free: what a new offer may reserve. */
  readonly free: number;
  readonly reserved: number;
  readonly consumed: number;
  readonly withdrawn: number;
}

export function slotCounts(slots: readonly SlotLike[]): SlotCounts {
  const count = (state: SlotState) => slots.filter(slot => slot.state === state).length;
  const withdrawn = count('withdrawn');
  return { live: slots.length - withdrawn, pending: count('pending'), free: count('authorised'), reserved: count('reserved'), consumed: count('consumed'), withdrawn };
}

/** "Filled": the requisition holds Slots and none is free or waiting for authorisation. */
export function isFilled(slots: readonly SlotLike[]): boolean {
  const counts = slotCounts(slots);
  return counts.live > 0 && counts.free === 0 && counts.pending === 0;
}

export type Resize
  = | { readonly add: number; readonly withdraw: readonly Id[] }
    | { readonly refused: 'slots_in_use' | 'slots_invalid' };

const byOrdinalDescending = (a: SlotLike, b: SlotLike) => b.ordinal - a.ordinal;

/**
 * How to reach `target` live Slots: add pending Slots, or withdraw the highest pending ones first
 * and then the highest free ones. A Slot reserved by an offer or consumed by a hire is never
 * withdrawn here, so a target below them is refused (`slots_in_use`).
 */
export function resize(slots: readonly SlotLike[], target: number): Resize {
  if (!Number.isInteger(target) || target < 1 || target > MAX_SLOTS) return { refused: 'slots_invalid' };
  const live = slots.filter(slot => slot.state !== 'withdrawn');
  if (target >= live.length) return { add: target - live.length, withdraw: [] };
  const removable = [
    ...live.filter(slot => slot.state === 'pending').sort(byOrdinalDescending),
    ...live.filter(slot => slot.state === 'authorised').sort(byOrdinalDescending),
  ];
  const excess = live.length - target;
  if (removable.length < excess) return { refused: 'slots_in_use' };
  return { add: 0, withdraw: removable.slice(0, excess).map(slot => slot.id) };
}

/** The Slots an authorisation frees: every pending one. */
export function toAuthorise(slots: readonly SlotLike[]): Id[] {
  return slots.filter(slot => slot.state === 'pending').map(slot => slot.id);
}

/** The Slots a refused or abandoned amendment drops: the pending ones it added. */
export function pendingToDrop(slots: readonly SlotLike[]): Id[] {
  return toAuthorise(slots);
}

export type Cancellation
  = | { readonly withdraw: readonly Id[] }
    | { readonly refused: 'slot_reserved' };

/**
 * Cancelling withdraws every Slot not consumed. An offer already sent holds a reserved Slot, and
 * cancelling never touches it: that offer is withdrawn first (`slot_reserved`).
 */
export function cancellation(slots: readonly SlotLike[]): Cancellation {
  if (slots.some(slot => slot.state === 'reserved')) return { refused: 'slot_reserved' };
  return { withdraw: slots.filter(slot => slot.state === 'pending' || slot.state === 'authorised').map(slot => slot.id) };
}

/** The free Slot an offer reserves: the lowest ordinal authorised, or none (`no_slot`). */
export function freeSlot(slots: readonly SlotLike[]): Id | null {
  return [...slots].filter(slot => slot.state === 'authorised').sort((a, b) => a.ordinal - b.ordinal)[0]?.id ?? null;
}

/** The next ordinals for `count` new Slots, after every Slot ever made (withdrawn ones keep theirs). */
export function nextOrdinals(slots: readonly SlotLike[], count: number): number[] {
  const last = slots.reduce((max, slot) => Math.max(max, slot.ordinal), 0);
  return Array.from({ length: count }, (_, index) => last + index + 1);
}
