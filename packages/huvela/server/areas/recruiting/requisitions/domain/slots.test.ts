import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { type SlotLike, type SlotState, cancellation, freeSlot, isFilled, nextOrdinals, pendingToDrop, resize, slotCounts, toAuthorise } from './slots';

const slots = (...states: SlotState[]): SlotLike[] => states.map((state, index) => ({ id: `slot-${index + 1}` as Id, ordinal: index + 1, state }));

describe('Slot accounting', () => {
  it('counts live, free, reserved and consumed Slots, and calls a requisition filled when none is free or pending', () => {
    const list = slots('authorised', 'reserved', 'consumed', 'withdrawn', 'pending');
    expect(slotCounts(list)).toEqual({ live: 4, pending: 1, free: 1, reserved: 1, consumed: 1, withdrawn: 1 });
    expect(isFilled(list)).toBe(false);
    expect(isFilled(slots('consumed', 'reserved', 'withdrawn'))).toBe(true);
    expect(isFilled(slots('withdrawn'))).toBe(false);
  });

  it('grows by adding pending Slots and shrinks by withdrawing the highest pending Slots, then the highest free ones', () => {
    expect(resize(slots('authorised', 'authorised'), 5)).toEqual({ add: 3, withdraw: [] });
    expect(resize(slots('authorised', 'authorised', 'pending', 'pending'), 2)).toEqual({ add: 0, withdraw: ['slot-4', 'slot-3'] });
    expect(resize(slots('authorised', 'reserved', 'authorised', 'pending'), 2)).toEqual({ add: 0, withdraw: ['slot-4', 'slot-3'] });
    expect(resize(slots('authorised', 'withdrawn', 'authorised'), 2)).toEqual({ add: 0, withdraw: [] });
  });

  it('never withdraws a reserved or consumed Slot', () => {
    expect(resize(slots('reserved', 'consumed', 'authorised'), 1)).toEqual({ refused: 'slots_in_use' });
    expect(resize(slots('reserved', 'consumed', 'authorised'), 2)).toEqual({ add: 0, withdraw: ['slot-3'] });
    expect(resize(slots('authorised'), 0)).toEqual({ refused: 'slots_invalid' });
  });

  it('authorises every pending Slot, and an abandoned amendment drops them', () => {
    const list = slots('authorised', 'pending', 'pending', 'withdrawn');
    expect(toAuthorise(list)).toEqual(['slot-2', 'slot-3']);
    expect(pendingToDrop(list)).toEqual(['slot-2', 'slot-3']);
  });

  it('cancels by withdrawing every Slot not consumed, refused while an offer holds one', () => {
    expect(cancellation(slots('authorised', 'pending', 'consumed', 'withdrawn'))).toEqual({ withdraw: ['slot-1', 'slot-2'] });
    expect(cancellation(slots('authorised', 'reserved'))).toEqual({ refused: 'slot_reserved' });
  });

  it('gives an offer the lowest free Slot, and numbers new Slots after every Slot ever made', () => {
    expect(freeSlot(slots('consumed', 'authorised', 'authorised'))).toBe('slot-2');
    expect(freeSlot(slots('reserved', 'pending'))).toBeNull();
    expect(nextOrdinals(slots('authorised', 'withdrawn'), 2)).toEqual([3, 4]);
    expect(nextOrdinals([], 1)).toEqual([1]);
  });
});
