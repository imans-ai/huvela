import { describe, expect, it } from 'vitest';
import { formatCode, looksLikePin, normaliseCode, normaliseIdentifier, pinProblem } from './pin';

describe('the rules of a Worker PIN', () => {
  it('accepts six digits that follow no pattern', () => {
    expect(pinProblem('482916')).toBeNull();
    expect(pinProblem('082916', '000731')).toBeNull();
  });

  it('refuses anything but six digits', () => {
    for (const pin of ['', '12345', '1234567', '12a456', ' 48291', '４８２９１６']) expect(pinProblem(pin)).toBe('pin_format');
  });

  it('refuses one digit repeated and a run up or down', () => {
    expect(pinProblem('777777')).toBe('pin_repeated');
    for (const pin of ['123456', '345678', '012345', '987654', '543210']) expect(pinProblem(pin)).toBe('pin_sequence');
    expect(pinProblem('123457')).toBeNull();
  });

  it('refuses the identifier the worker types, or its last six digits', () => {
    expect(pinProblem('004821', '004821')).toBe('pin_matches_code');
    expect(pinProblem('004821', 'MAO-1004821')).toBe('pin_matches_code');
    expect(pinProblem('004821', '4821')).toBeNull();
  });

  it('tells a typed PIN of the right shape before any hashing', () => {
    expect(looksLikePin('482916')).toBe(true);
    expect(looksLikePin('48291')).toBe(false);
  });
});

describe('the one-time code', () => {
  it('ignores the spaces and hyphens a person adds while copying it', () => {
    expect(normaliseCode('1234 5678')).toBe('12345678');
    expect(normaliseCode('1234-5678')).toBe('12345678');
    expect(normaliseCode('1234567')).toBeNull();
    expect(normaliseCode('1234567a')).toBeNull();
  });

  it('is read out in two groups of four', () => {
    expect(formatCode('12345678')).toBe('1234 5678');
  });
});

describe('the identifier a worker types', () => {
  it('is trimmed, and nothing or an absurd length is no identifier', () => {
    expect(normaliseIdentifier('  004821 ')).toBe('004821');
    expect(normaliseIdentifier('   ')).toBeNull();
    expect(normaliseIdentifier('9'.repeat(65))).toBeNull();
  });
});
