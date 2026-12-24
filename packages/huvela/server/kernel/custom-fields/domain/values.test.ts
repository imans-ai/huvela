import { describe, expect, it } from 'vitest';
import { changeOptions, checkDefinition } from './definition';
import { type FieldType, decodeFieldValue, encodeFieldValue, parseFieldValue } from './values';

const PERSON = '0190d6a4-1a2b-7c3d-8e4f-5a6b7c8d9e0f';

/** Types, stores and reads back a value. */
function roundTrip(type: FieldType, raw: unknown, activeOptions?: string[]) {
  const parsed = parseFieldValue({ type, activeOptions }, raw);
  if ('refused' in parsed) return parsed;
  return { value: decodeFieldValue(type, encodeFieldValue(type, parsed.value)) };
}

describe('value typing for the eight field types', () => {
  it('text: a trimmed string of at most 2000 characters', () => {
    expect(roundTrip('text', '  Turno B  ')).toEqual({ value: 'Turno B' });
    expect(roundTrip('text', 42)).toEqual({ refused: 'value_text' });
    expect(roundTrip('text', 'x'.repeat(2001))).toEqual({ refused: 'value_text' });
  });

  it('number: an exact decimal, written canonically', () => {
    expect(roundTrip('number', '0012.50')).toEqual({ value: '12.5' });
    expect(roundTrip('number', 3)).toEqual({ value: '3' });
    expect(roundTrip('number', '-0.10')).toEqual({ value: '-0.1' });
    expect(roundTrip('number', '1234567890.123456789')).toEqual({ value: '1234567890.123456789' });
    expect(roundTrip('number', '1e3')).toEqual({ refused: 'value_number' });
    expect(roundTrip('number', 'doze')).toEqual({ refused: 'value_number' });
    expect(roundTrip('number', Number.NaN)).toEqual({ refused: 'value_number' });
  });

  it('date: a calendar date', () => {
    expect(roundTrip('date', '2026-02-28')).toEqual({ value: '2026-02-28' });
    expect(roundTrip('date', '2026-02-30')).toEqual({ refused: 'value_date' });
    expect(roundTrip('date', '28/02/2026')).toEqual({ refused: 'value_date' });
  });

  it('boolean: true or false, never a string', () => {
    expect(roundTrip('boolean', false)).toEqual({ value: false });
    expect(roundTrip('boolean', 'true')).toEqual({ refused: 'value_boolean' });
  });

  it('option: the code of an option still offered', () => {
    expect(roundTrip('option', 'p', ['p', 'm', 'g'])).toEqual({ value: 'p' });
    expect(roundTrip('option', 'gg', ['p', 'm', 'g'])).toEqual({ refused: 'value_option' });
  });

  it('multi-option: distinct codes of options still offered', () => {
    expect(roundTrip('multi_option', ['en', 'es'], ['en', 'es', 'fr'])).toEqual({ value: ['en', 'es'] });
    expect(roundTrip('multi_option', ['en', 'en'], ['en', 'es'])).toEqual({ refused: 'value_option' });
    expect(roundTrip('multi_option', ['de'], ['en', 'es'])).toEqual({ refused: 'value_option' });
    expect(roundTrip('multi_option', 'en', ['en'])).toEqual({ refused: 'value_option' });
  });

  it('person reference: a Person id', () => {
    expect(roundTrip('person', PERSON.toUpperCase())).toEqual({ value: PERSON });
    expect(roundTrip('person', 'Maria')).toEqual({ refused: 'value_person' });
  });

  it('catalog reference: the code of an item, official or the Organization\'s', () => {
    expect(roundTrip('catalog', '07')).toEqual({ value: '07' });
    expect(roundTrip('catalog', 'tecnico')).toEqual({ value: 'tecnico' });
    expect(roundTrip('catalog', 'não é código')).toEqual({ refused: 'value_catalog' });
  });

  it('an empty value of any type clears it', () => {
    for (const type of ['text', 'number', 'date', 'boolean', 'option', 'multi_option', 'person', 'catalog'] as const) {
      expect(parseFieldValue({ type }, null)).toEqual({ value: null });
      expect(decodeFieldValue(type, encodeFieldValue(type, null))).toBeNull();
    }
    expect(parseFieldValue({ type: 'text' }, '  ')).toEqual({ value: null });
    expect(parseFieldValue({ type: 'multi_option' }, [])).toEqual({ value: null });
  });
});

describe('a field\'s definition', () => {
  const base = { key: 'shirt_size', type: 'option' as const, labels: { en: 'Shirt size' }, options: [{ code: 'm', labels: { en: 'M' }, active: true }], catalogKind: null };

  it('is normalized when valid', () => {
    expect(checkDefinition({ ...base, key: ' shirt_size ', labels: { EN: ' Shirt size ' } })).toEqual({ definition: { ...base, labels: { en: 'Shirt size' } } });
  });

  it('refuses a key that is not snake_case, and a field without a label', () => {
    expect(checkDefinition({ ...base, key: 'Shirt Size' })).toEqual({ refused: 'invalid_key' });
    expect(checkDefinition({ ...base, labels: {} })).toEqual({ refused: 'label_required' });
  });

  it('asks options of the option types only, and a Catalog Kind of a catalog reference only', () => {
    expect(checkDefinition({ ...base, options: [] })).toEqual({ refused: 'options_required' });
    expect(checkDefinition({ ...base, type: 'text' })).toEqual({ refused: 'options_not_allowed' });
    expect(checkDefinition({ ...base, type: 'catalog', options: [] })).toEqual({ refused: 'catalog_kind_required' });
    expect(checkDefinition({ ...base, type: 'text', options: [], catalogKind: 'people.education_level' })).toEqual({ refused: 'catalog_kind_not_allowed' });
    expect(checkDefinition({ ...base, options: [...base.options, { code: 'm', labels: { en: 'M' }, active: true }] })).toEqual({ refused: 'duplicate_option' });
  });

  it('keeps every option once values may carry it: retire, never remove', () => {
    const current = [{ code: 'm', labels: { en: 'M' }, active: true }, { code: 'g', labels: { en: 'L' }, active: true }];
    expect(changeOptions('option', current, [current[0]!])).toEqual({ refused: 'option_removed' });
    expect(changeOptions('option', current, [current[0]!, { ...current[1]!, active: false }])).toEqual({ options: [current[0], { ...current[1], active: false }] });
    expect(changeOptions('option', current, current.map(option => ({ ...option, active: false })))).toEqual({ refused: 'options_required' });
  });
});
