import { describe, expect, it } from 'vitest';
import { normaliseFreeText } from './identity';

describe('free-text identifiers of the generic pack', () => {
  it('removes spaces and separators and uppercases, so the same number typed twice matches', () => {
    expect(normaliseFreeText(' ab-123.456/7 ')).toBe('AB1234567');
    expect(normaliseFreeText('ab 123 4567')).toBe(normaliseFreeText('AB-1234567'));
  });

  it('refuses a value with nothing identifying, other characters or too long', () => {
    expect(normaliseFreeText(' - . ')).toBeNull();
    expect(normaliseFreeText('12#34')).toBeNull();
    expect(normaliseFreeText('9'.repeat(65))).toBeNull();
  });

  it('keeps letters of any script', () => {
    expect(normaliseFreeText('ñ-123')).toBe('Ñ123');
  });
});
