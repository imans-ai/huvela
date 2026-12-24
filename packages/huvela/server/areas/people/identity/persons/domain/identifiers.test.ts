import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../../kernel/time';
import { effectiveSchemes, placeIdentifier, validInterval, validityOn } from './identifiers';

const day = (text: string) => LocalDate.parse(text);
const freeText = [
  { code: 'tax_id', unique: false, primary: false },
  { code: 'passport', unique: false, primary: false },
];
const declared = [
  { code: 'cpf', unique: true, primary: true },
  { code: 'rg', unique: false, primary: false },
];

describe('effective schemes', () => {
  it('makes the Organization\'s chosen scheme the one primary and unique scheme where the pack lets it choose', () => {
    expect(effectiveSchemes(freeText, { organizationChoosesPrimary: true, chosenPrimary: 'tax_id' })).toEqual([
      { code: 'tax_id', unique: true, primary: true },
      { code: 'passport', unique: false, primary: false },
    ]);
    expect(effectiveSchemes(freeText, { organizationChoosesPrimary: true, chosenPrimary: null }).some(scheme => scheme.unique)).toBe(false);
  });

  it('keeps the pack\'s flags where the pack decides', () => {
    expect(effectiveSchemes(declared, { organizationChoosesPrimary: false, chosenPrimary: 'rg' })).toEqual(declared);
  });
});

describe('placing a new identifier', () => {
  it('is new when nobody holds the value', () => {
    expect(placeIdentifier({ personId: 'a', unique: true, held: [] })).toEqual({ kind: 'new' });
  });

  it('is a conflict on a unique scheme held by another Person, verified or not', () => {
    expect(placeIdentifier({ personId: 'a', unique: true, held: [{ identifierId: 'i1', personId: 'b' }] }))
      .toEqual({ kind: 'conflict', personId: 'b', identifierId: 'i1' });
  });

  it('lets another Person share the value of a scheme that is not unique', () => {
    expect(placeIdentifier({ personId: 'a', unique: false, held: [{ identifierId: 'i1', personId: 'b' }] })).toEqual({ kind: 'new' });
  });

  it('keeps one row per scheme and value for a Person', () => {
    expect(placeIdentifier({ personId: 'a', unique: false, held: [{ identifierId: 'i2', personId: 'a' }] })).toEqual({ kind: 'already_held', identifierId: 'i2' });
  });
});

describe('validity', () => {
  it('reads a row as valid, not yet valid or ended on a date', () => {
    const row = { validFrom: day('2024-01-01'), validTo: day('2030-12-31') };
    expect(validityOn(row, day('2023-12-31'))).toBe('not_yet');
    expect(validityOn(row, day('2024-01-01'))).toBe('valid');
    expect(validityOn(row, day('2030-12-31'))).toBe('valid');
    expect(validityOn(row, day('2031-01-01'))).toBe('ended');
    expect(validityOn({ validFrom: null, validTo: null }, day('1990-01-01'))).toBe('valid');
  });

  it('refuses an interval whose end is before its start', () => {
    expect(validInterval(day('2024-01-02'), day('2024-01-01'))).toBe(false);
    expect(validInterval(day('2024-01-02'), day('2024-01-02'))).toBe(true);
    expect(validInterval(null, day('2024-01-01'))).toBe(true);
  });
});
