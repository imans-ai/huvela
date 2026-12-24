import { describe, expect, it } from 'vitest';
import { Quantity } from './quantity';

const q = (text: string) => Quantity.parse(text);

describe('exact quantities', () => {
  it('adds and subtracts decimals without drifting', () => {
    expect(Quantity.sum([q('0.1'), q('0.2'), q('0.3')])).toBe('0.6');
    expect(Quantity.minus(q('1'), q('1.25'))).toBe('-0.25');
    expect(Quantity.negate(q('0'))).toBe('0');
  });

  it('scales and rounds to a step', () => {
    expect(Quantity.scale(q('22'), 184, 365, Quantity.half, 'nearest')).toBe('11');
    expect(Quantity.scale(q('22'), 200, 365, Quantity.half, 'up')).toBe('12.5');
    expect(Quantity.scale(q('22'), 200, 365, Quantity.half, 'down')).toBe('12');
    expect(Quantity.times(q('160'), '0.1207', q('0.01'), 'nearest')).toBe('19.31');
    expect(Quantity.ratio(q('2'), q('8'), q('0.01'), 'nearest')).toBe('0.25');
  });

  it('refuses what is not a quantity', () => {
    expect(Quantity.is('1.23456')).toBe(false);
    expect(() => q('abc')).toThrow();
  });
});
