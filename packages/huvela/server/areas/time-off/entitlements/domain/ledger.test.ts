import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { type LedgerFacts, type LotFacts, allocate, deadlineOf, figuresOf, totalOf, usableOn } from './ledger';
import { Quantity } from './quantity';

const d = (text: string) => LocalDate.parse(text);
const q = (text: string) => Quantity.parse(text);

function lot(id: string, input: Partial<LotFacts> & { entries?: readonly LedgerFacts[] } = {}): LotFacts {
  return {
    id,
    state: 'vested',
    earnFrom: d('2026-01-01'),
    availableFrom: d('2026-01-01'),
    useBy: null,
    expiresOn: null,
    entries: [{ kind: 'grant', quantity: q('10'), effectiveOn: d('2026-01-01') }],
    reserved: Quantity.zero,
    ...input,
  };
}

describe('the figures of a lot', () => {
  it('derives earned, taken, scheduled, sold, expired, reserved and available from the entries', () => {
    const facts = lot('a', {
      reserved: q('2'),
      entries: [
        { kind: 'grant', quantity: q('22'), effectiveOn: d('2026-01-01') },
        { kind: 'consumption', quantity: q('-3'), effectiveOn: d('2026-03-02') },
        { kind: 'reversal', quantity: q('1'), effectiveOn: d('2026-03-02') },
        { kind: 'consumption', quantity: q('-5'), effectiveOn: d('2026-08-03') },
        { kind: 'cash_out', quantity: q('-1.5'), effectiveOn: d('2026-04-01') },
      ],
    });
    expect(figuresOf(facts, d('2026-06-01'))).toEqual({
      earned: '22', taken: '2', scheduled: '5', sold: '1.5', expired: '0', balance: '13.5', reserved: '2', available: '11.5', usable: true,
    });
  });

  it('makes nothing available on an expired, closed or forfeited lot, nor on a lot past its expiry', () => {
    expect(figuresOf(lot('a', { state: 'expired' }), d('2026-06-01')).available).toBe('0');
    expect(figuresOf(lot('a', { expiresOn: d('2026-06-01') }), d('2026-06-01')).usable).toBe(false);
    expect(usableOn(lot('a', { expiresOn: d('2026-06-01') }), d('2026-05-31'))).toBe(true);
    expect(usableOn(lot('a', { availableFrom: d('2026-07-01') }), d('2026-06-01'))).toBe(false);
  });

  it('sums lots and names the deadline: the use-by date, or the day before it expires when that comes first', () => {
    const one = figuresOf(lot('a'), d('2026-06-01'));
    const two = figuresOf(lot('b', { entries: [{ kind: 'opening', quantity: q('2.5'), effectiveOn: d('2026-01-01') }] }), d('2026-06-01'));
    expect(totalOf([one, two]).available).toBe('12.5');
    expect(deadlineOf({ useBy: d('2026-12-31'), expiresOn: d('2026-10-01') })).toBe('2026-09-30');
    expect(deadlineOf({ useBy: d('2026-03-31'), expiresOn: d('2027-01-01') })).toBe('2026-03-31');
    expect(deadlineOf({ useBy: null, expiresOn: null })).toBeNull();
  });
});

describe('allocation across lots', () => {
  it('takes the lot whose deadline comes first, then the next, net of reservations', () => {
    const lots = [
      lot('late', { useBy: d('2026-12-31') }),
      lot('early', { useBy: d('2026-03-31'), reserved: q('4') }),
      lot('none'),
    ];
    expect(allocate(lots, q('8'), { on: d('2026-02-02'), negativeLimit: Quantity.zero })).toEqual({
      state: 'allocated',
      draws: [{ lotId: 'early', quantity: '6' }, { lotId: 'late', quantity: '2' }],
      negative: '0',
      available: '26',
    });
  });

  it('ignores lots not usable on the date', () => {
    const lots = [lot('expired', { expiresOn: d('2026-02-01') }), lot('future', { availableFrom: d('2026-05-01') }), lot('open')];
    expect(allocate(lots, q('3'), { on: d('2026-02-02'), negativeLimit: Quantity.zero })).toMatchObject({ state: 'allocated', draws: [{ lotId: 'open', quantity: '3' }] });
  });

  it('lets the balance go negative on the latest lot only down to the limit', () => {
    const lots = [lot('first', { useBy: d('2026-06-30') }), lot('second', { useBy: d('2026-12-31') })];
    expect(allocate(lots, q('22'), { on: d('2026-02-02'), negativeLimit: q('2') })).toEqual({
      state: 'allocated',
      draws: [{ lotId: 'first', quantity: '10' }, { lotId: 'second', quantity: '12' }],
      negative: '2',
      available: '20',
    });
    expect(allocate(lots, q('22.5'), { on: d('2026-02-02'), negativeLimit: q('2') })).toEqual({ state: 'shortfall', missing: '2.5', available: '20' });
  });

  it('answers a shortfall with nothing to draw from', () => {
    expect(allocate([], q('1'), { on: d('2026-02-02'), negativeLimit: q('5') })).toEqual({ state: 'shortfall', missing: '1', available: '0' });
  });
});
