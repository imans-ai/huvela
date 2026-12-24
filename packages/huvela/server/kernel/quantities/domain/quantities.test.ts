import { describe, expect, it } from 'vitest';
import { HuvelaError } from '../../errors';
import { Duration, Money, Rate, Ratio, roundingPolicy } from '..';

const brl = (amount: string) => Money.parse(amount, 'BRL');
const amounts = (parts: Money[]) => parts.map(part => part.toDecimalString());

describe('Money', () => {
  it('reads and writes decimal strings exactly, padded to the currency exponent', () => {
    expect(brl('1234.5').toDecimalString()).toBe('1234.50');
    expect(brl('-0.07').toDecimalString()).toBe('-0.07');
    expect(brl('0.123').toDecimalString()).toBe('0.123');
    expect(Money.parse('1235', 'JPY').toDecimalString()).toBe('1235');
    expect(Money.parse('1.5', 'KWD').toDecimalString()).toBe('1.500');
    expect(Money.ofMinor(12345, 'BRL').toDecimalString()).toBe('123.45');
    expect(Money.ofMinor(12345, 'KWD').toDecimalString()).toBe('12.345');
    expect(Money.ofMinor(12345, 'JPY').toDecimalString()).toBe('12345');
    expect(brl('10').toJSON()).toEqual({ amount: '10.00', currency: 'BRL' });
  });

  it('adds and subtracts without binary drift', () => {
    expect(brl('0.1').plus(brl('0.2')).toDecimalString()).toBe('0.30');
    expect(brl('0.30').minus(brl('0.1')).equals(brl('0.2'))).toBe(true);
    expect(Money.sum([brl('0.1'), brl('0.1'), brl('0.1')], 'BRL').toDecimalString()).toBe('0.30');
  });

  it('refuses to mix currencies', () => {
    expect(() => brl('1').plus(Money.parse('1', 'EUR'))).toThrow(HuvelaError);
    expect(brl('1').equals(Money.parse('1', 'EUR'))).toBe(false);
  });

  it('multiplies by a rate or a ratio exactly and keeps precision until rounded', () => {
    expect(brl('2345.67').times(Rate.parse('0.12')).toDecimalString()).toBe('281.4804');
    const third = brl('100').times(Ratio.of(1, 3));
    expect(() => third.toDecimalString()).toThrow(/round/);
    expect(third.times(Ratio.of(3)).equals(brl('100'))).toBe(true);
    expect(third.round(roundingPolicy({ mode: 'half_even', scale: 2, point: 'total' })).toDecimalString()).toBe('33.33');
  });

  it('compares', () => {
    expect(brl('1.00').compare(brl('1'))).toBe(0);
    expect(brl('0.99').compare(brl('1'))).toBe(-1);
    expect(brl('-1').isNegative()).toBe(true);
    expect(Money.zero('BRL').isZero()).toBe(true);
  });

  describe('allocation', () => {
    it('loses no unit in a currency with exponent 2', () => {
      const parts = brl('0.10').allocate([1, 1, 1]);
      expect(amounts(parts)).toEqual(['0.04', '0.03', '0.03']);
      expect(Money.sum(parts, 'BRL').equals(brl('0.10'))).toBe(true);
    });

    it('loses no unit in a currency with exponent 0', () => {
      expect(amounts(Money.parse('100', 'JPY').allocate([1, 1, 1]))).toEqual(['34', '33', '33']);
    });

    it('loses no unit in a currency with exponent 3', () => {
      expect(amounts(Money.parse('10', 'KWD').allocate([1, 1, 1]))).toEqual(['3.334', '3.333', '3.333']);
    });

    it('gives leftover units to the largest remainders and splits by rates', () => {
      const parts = brl('1000.00').allocate([Rate.parse('0.333'), Rate.parse('0.667')]);
      expect(amounts(parts)).toEqual(['333.00', '667.00']);
      expect(amounts(brl('100.00').allocate([1, 2, 3]))).toEqual(['16.67', '33.33', '50.00']);
      expect(amounts(brl('-0.05').allocate([1, 1]))).toEqual(['-0.03', '-0.02']);
    });

    it('refuses an amount that is not whole at the allocation scale', () => {
      expect(() => brl('0.105').allocate([1, 1])).toThrow(/round/);
      expect(amounts(brl('0.105').allocate([1, 1], { scale: 3 }))).toEqual(['0.053', '0.052']);
    });
  });

  describe('rounding through a declared policy', () => {
    it('applies each mode at the policy scale', () => {
      const at = (amount: string, mode: Parameters<typeof roundingPolicy>[0]['mode']) =>
        brl(amount).round(roundingPolicy({ mode, scale: 2, point: 'total' })).toDecimalString();
      expect(at('2.345', 'half_up')).toBe('2.35');
      expect(at('2.345', 'half_down')).toBe('2.34');
      expect(at('2.345', 'half_even')).toBe('2.34');
      expect(at('2.355', 'half_even')).toBe('2.36');
      expect(at('2.349', 'down')).toBe('2.34');
      expect(at('-2.349', 'down')).toBe('-2.34');
      expect(at('2.341', 'up')).toBe('2.35');
      expect(at('-2.341', 'floor')).toBe('-2.35');
      expect(at('-2.349', 'ceiling')).toBe('-2.34');
      expect(at('-2.345', 'half_up')).toBe('-2.35');
    });

    // Fictional progressive contribution with two bands: 7.5% up to 1000.05 and 9% above.
    // Rounding each band early, rather than once at the declared point, moves the result by one
    // centavo: a difference that is acceptable only when the rounding is documented.
    const bands = [
      { from: brl('0'), to: brl('1000.05'), rate: Rate.parse('0.075') },
      { from: brl('1000.05'), to: brl('2000.00'), rate: Rate.parse('0.09') },
    ];
    function contribution(salary: Money, policy: ReturnType<typeof roundingPolicy>): Money {
      const parts = bands.map(({ from, to, rate }) => {
        const top = salary.compare(to) < 0 ? salary : to;
        const base = top.compare(from) > 0 ? top.minus(from) : Money.zero('BRL');
        return base.times(rate).roundAt('per_band', policy);
      });
      return Money.sum(parts, 'BRL').roundAt('total', policy);
    }

    it('rounds only at the declared point', () => {
      const salary = brl('1100.10');
      const atTotal = contribution(salary, roundingPolicy({ mode: 'half_up', scale: 2, point: 'total' }));
      const perBand = contribution(salary, roundingPolicy({ mode: 'half_up', scale: 2, point: 'per_band' }));
      expect(atTotal.toDecimalString()).toBe('84.01');
      expect(perBand.toDecimalString()).toBe('84.00');
      expect(atTotal.minus(perBand).equals(brl('0.01'))).toBe(true);
    });

    it('refuses a policy without a known mode, a scale or a point', () => {
      expect(() => roundingPolicy({ mode: 'nearest' as never, scale: 2, point: 'total' })).toThrow();
      expect(() => roundingPolicy({ mode: 'half_up', scale: 1.5, point: 'total' })).toThrow();
      expect(() => roundingPolicy({ mode: 'half_up', scale: 2, point: '' })).toThrow();
    });
  });

  describe('JavaScript numbers', () => {
    it('cannot become money, a rate or a ratio without naming the scale', () => {
      expect(() => Money.parse(12.3 as never, 'BRL')).toThrow(HuvelaError);
      expect(() => Money.ofMinor(12.5, 'BRL')).toThrow(RangeError);
      expect(() => Rate.parse(0.5 as never)).toThrow(HuvelaError);
      expect(() => Ratio.of(0.5, 1)).toThrow(RangeError);
      expect(() => brl('1').allocate([0.5, 0.5])).toThrow(HuvelaError);
      expect(() => Duration.seconds(1.5)).toThrow(RangeError);
    });

    it('convert explicitly at a named scale from their shortest decimal form', () => {
      expect(Money.fromFloat(0.1 + 0.2, 'BRL', { scale: 2 }).toDecimalString()).toBe('0.30');
      expect(Money.fromFloat(1.005, 'BRL', { scale: 2, mode: 'half_up' }).toDecimalString()).toBe('1.01');
      expect(Money.fromFloat(1e21, 'JPY', { scale: 0 }).toDecimalString()).toBe('1000000000000000000000');
      expect(Rate.fromFloat(0.075, { scale: 4 }).toDecimalString()).toBe('0.075');
      expect(Rate.fromFloat(1e-7, { scale: 6 }).toDecimalString()).toBe('0');
    });
  });

  it('refuses malformed strings and unknown currencies', () => {
    for (const text of ['', '1,50', '1.', '.5', '1e3', ' 1', 'NaN']) expect(() => brl(text), text).toThrow(HuvelaError);
    expect(() => Money.parse('1', 'XXX')).toThrow(HuvelaError);
  });

  it('parses from the wire with a zod schema', () => {
    const parsed = Money.schema.safeParse({ amount: '10.5', currency: 'BRL' });
    expect(parsed.success && parsed.data.toDecimalString()).toBe('10.50');
    expect(Money.schema.safeParse({ amount: 10.5, currency: 'BRL' }).success).toBe(false);
    expect(Money.schema.safeParse({ amount: '10.5', currency: 'ZZZ' }).success).toBe(false);
  });
});

describe('Rate', () => {
  it('is a fraction, read from a fraction or a percentage', () => {
    expect(Rate.percent('7.5').equals(Rate.parse('0.075'))).toBe(true);
    expect(Rate.parse('0.5').complement().toDecimalString()).toBe('0.5');
    expect(Rate.parse('0.08').times(Rate.parse('0.5')).toDecimalString()).toBe('0.04');
    expect(Rate.parse('0.1').plus(Rate.parse('0.2')).toJSON()).toBe('0.3');
    expect(Rate.of(Ratio.of(1, 3)).round(roundingPolicy({ mode: 'half_up', scale: 4, point: 'rate' })).toDecimalString()).toBe('0.3333');
    expect(Rate.schema.safeParse('0.2').success).toBe(true);
    expect(Rate.schema.safeParse(0.2).success).toBe(false);
  });
});

describe('Ratio', () => {
  it('is exact and normalised', () => {
    const ratio = Ratio.of(14, 60);
    expect([ratio.numerator, ratio.denominator]).toEqual([7n, 30n]);
    expect(Ratio.of(1, -2).toString()).toBe('-1/2');
    expect(Ratio.of(1, 3).times(Ratio.of(3, 1)).equals(Ratio.of(1))).toBe(true);
    expect(() => Ratio.of(1, 0)).toThrow(RangeError);
  });
});

describe('Duration', () => {
  it('holds 52 minutes 30 seconds exactly', () => {
    const nightHour = Duration.of({ minutes: 52, seconds: 30 });
    expect(nightHour.toSeconds()).toBe(3150);
    expect(nightHour.inHours().equals(Ratio.of(7, 8))).toBe(true);
    expect(nightHour.times(8).equals(Duration.hours(7))).toBe(true);
    expect(nightHour.toJSON()).toBe(3150);
  });

  it('pays an hourly amount for a duration exactly', () => {
    const hourly = brl('20.00');
    expect(hourly.times(Duration.of({ minutes: 52, seconds: 30 }).inHours()).toDecimalString()).toBe('17.50');
  });

  it('adds, subtracts and compares', () => {
    expect(Duration.hours(1).minus(Duration.minutes(90)).isNegative()).toBe(true);
    expect(Duration.minutes(1).plus(Duration.seconds(30)).compare(Duration.seconds(90))).toBe(0);
    expect(Duration.schema.parse(60).equals(Duration.minutes(1))).toBe(true);
    expect(Duration.schema.safeParse(1.5).success).toBe(false);
  });
});
