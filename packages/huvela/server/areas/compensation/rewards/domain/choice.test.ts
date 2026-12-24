import { describe, expect, it } from 'vitest';
import { priceChoices } from './choice';

const terms = {
  unit: 'points' as const,
  wallets: [{ code: 'food', limit: '10.10', categories: ['food'] }, { code: 'flex', limit: '20', categories: ['culture'] }],
  menu: [
    { code: 'meal', planId: '11111111-1111-4111-8111-111111111111', option: 'regular', category: 'food', wallet: 'food', price: '10.10', locked: true },
    { code: 'film', planId: '22222222-2222-4222-8222-222222222222', option: 'regular', category: 'culture', wallet: 'flex', price: '11.05' },
    { code: 'book', planId: '33333333-3333-4333-8333-333333333333', option: 'regular', category: 'culture', wallet: 'flex', price: '8.96' },
  ],
  defaults: ['film'],
};

describe('choice allocations', () => {
  it('pins compulsory lines and never transfers unspent allocation between wallets', () => {
    expect(priceChoices(terms, ['film']).map(({ code, price }) => [code, price])).toEqual([['meal', '10.10'], ['film', '11.05']]);
    expect(() => priceChoices(terms, ['film', 'book'])).toThrow();
  });

  it('refuses categories outside their wallet and unknown selections', () => {
    expect(() => priceChoices({ ...terms, wallets: [{ code: 'food', limit: '99', categories: ['culture'] }] }, [])).toThrow();
    expect(() => priceChoices(terms, ['unknown'])).toThrow();
  });
});
