import { describe, expect, it } from 'vitest';
import { identifierCore, matchesIdentifier } from './search';

describe('finding a tax identifier with or without its mask', () => {
  const cnpj = '12.345.678/0001-95';

  it('keeps only letters and digits', () => {
    expect(identifierCore(cnpj)).toBe('12345678000195');
    expect(identifierCore(' ab.12-c ')).toBe('AB12C');
  });

  it('finds a masked identifier by its plain digits, its mask, or a part of either', () => {
    expect(matchesIdentifier('12345678000195', cnpj)).toBe(true);
    expect(matchesIdentifier('12.345.678/0001-95', '12345678000195')).toBe(true);
    expect(matchesIdentifier('12.345.678', cnpj)).toBe(true);
    expect(matchesIdentifier('0001-95', cnpj)).toBe(true);
    expect(matchesIdentifier('000195', cnpj)).toBe(true);
  });

  it('does not find a different identifier', () => {
    expect(matchesIdentifier('98.765.432/0001-10', cnpj)).toBe(false);
  });

  it('ignores searches too short to tell records apart, and names', () => {
    expect(matchesIdentifier('12', cnpj)).toBe(false);
    expect(matchesIdentifier('1.2', cnpj)).toBe(false);
    expect(matchesIdentifier('taruvel', 'TARUVEL01')).toBe(false);
    expect(matchesIdentifier('123', null)).toBe(false);
  });

  it('finds an alphanumeric identifier ignoring case', () => {
    expect(matchesIdentifier('ab.12', 'AB12CD34')).toBe(true);
  });
});
