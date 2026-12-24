import { describe, expect, it } from 'vitest';
import { reconcileLines } from './reconciliation';

const sent = { key: 'R1/base', quantity: '8.00', unit: 'hours', amount: '10.40', currency: 'BRL' };

describe('reconciling a processor return', () => {
  it('compares exact decimals, without inventing an amount when none was sent', () => {
    expect(reconcileLines([{ ...sent, amount: null }], [{ ...sent, quantity: '8' }])).toEqual([]);
    expect(reconcileLines([sent], [{ ...sent, amount: '10.4', quantity: '8' }])).toEqual([]);
  });

  it('checks both operands and does not treat processor-owned lines as unexpected', () => {
    expect(reconcileLines([sent], [
      { ...sent, quantity: '7', amount: '11' },
      { ...sent, key: 'R1/base-tax', processorOwned: true },
      { ...sent, key: 'R1/bonus' },
    ]).map(row => row.kind)).toEqual(['quantity_differs', 'amount_differs', 'unexpected']);
    expect(reconcileLines([sent], []).map(row => row.kind)).toEqual(['missing']);
  });
});
