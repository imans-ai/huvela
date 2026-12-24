import { describe, expect, it } from 'vitest';
import {
  type CustomField, type CustomFieldValues, changeFieldInput, fieldRows, fieldSchema, fieldState, labelOf, newFieldInput, setValueInput, valueSchema,
  valueState, valueText,
} from '../../app/kernel/custom-fields/types';

/**
 * The pure part of the custom-fields screens: which fields a record shows, how each type of value is
 * written for people, and the field and value forms' route input.
 */
const field = (overrides: Partial<CustomField>): CustomField => ({
  id: overrides.key ?? 'f', entity: 'people.relationship', key: 'f', type: 'text', dataClass: 'employment', labels: { en: 'Field' },
  effectiveDated: false, options: [], catalogKind: null, archived: false, archivedAt: null, version: 1, ...overrides,
});
const copy = { locale: 'en', defaultLocale: 'pt-br', translate: (key: string) => `t:${key}`, date: (date: string) => `d:${date}` };

describe('a record\'s fields', () => {
  const view: CustomFieldValues = {
    entity: 'people.relationship',
    on: '2026-11-14',
    defaultLocale: 'pt-br',
    capabilities: { read: 'huvela.people.view', write: 'huvela.people.manage', export: 'huvela.people.export' },
    fields: [
      field({ key: 'office_days', type: 'number', effectiveDated: true }),
      field({ key: 'allowance', type: 'number', dataClass: 'compensation' }),
      field({ key: 'badge' }),
      field({ key: 'old_code', archived: true }),
      field({ key: 'old_kept', archived: true }),
    ],
    records: [{
      recordId: 'r1',
      values: { office_days: { value: '3', from: '2026-06-01', to: null }, old_kept: { value: 'A1', from: null, to: null } },
      hidden: ['allowance'],
    }],
    omitted: [],
  };

  it('shows each field in use, a hidden value as hidden, and an archived field only with a value', () => {
    expect(fieldRows(view, 'r1').map(row => [row.field.key, row.reading.state])).toEqual([
      ['office_days', 'value'],
      ['allowance', 'hidden'],
      ['badge', 'empty'],
      ['old_kept', 'value'],
    ]);
    expect(fieldRows(view, 'other').map(row => row.field.key)).toEqual(['office_days', 'allowance', 'badge']);
  });
});

describe('values written for people', () => {
  it('follow the field\'s type', () => {
    const options = [{ code: 'm', labels: { en: 'Medium' }, active: true }, { code: 'g', labels: { 'pt-br': 'Grande' }, active: false }];
    expect(valueText(field({ type: 'number' }), { value: '1234.5', from: null, to: null }, copy)).toBe('1,234.5');
    expect(valueText(field({ type: 'date' }), { value: '2026-02-01', from: null, to: null }, copy)).toBe('d:2026-02-01');
    expect(valueText(field({ type: 'boolean' }), { value: true, from: null, to: null }, copy)).toBe('t:huvela.custom_fields.values.yes');
    expect(valueText(field({ type: 'option', options }), { value: 'g', from: null, to: null }, copy)).toBe('Grande');
    expect(valueText(field({ type: 'multi_option', options }), { value: ['m', 'g'], from: null, to: null }, copy)).toBe('Medium, Grande');
    expect(valueText(field({ type: 'person' }), { value: 'p1', from: null, to: null, display: { name: 'Ana Teste' } }, copy)).toBe('Ana Teste');
    expect(valueText(field({ type: 'catalog' }), { value: '07', from: null, to: null, display: { labelKey: 'k', labels: {} } }, copy)).toBe('t:k');
    expect(valueText(field({ type: 'catalog' }), { value: 'mba', from: null, to: null, display: { labelKey: null, labels: { en: 'MBA' } } }, copy)).toBe('MBA');
    expect(valueText(field({ type: 'text' }), { value: 'Turno B', from: null, to: null }, copy)).toBe('Turno B');
    expect(labelOf({}, 'en', null, 'fallback')).toBe('fallback');
  });
});

describe('the forms', () => {
  it('turn a new field into route input, with options only for the option types', () => {
    const state = { ...fieldState('people.relationship', null), key: ' shirt_size ', type: 'option' as const, labels: { 'pt-br': 'Camiseta', 'en': '', 'es': '' } };
    state.options = [{ code: 'm', labels: { 'pt-br': 'M', 'en': '', 'es': '' }, active: true }];
    expect(newFieldInput(state)).toEqual({
      entity: 'people.relationship', key: 'shirt_size', type: 'option', dataClass: 'employment', labels: { 'pt-br': 'Camiseta' }, effectiveDated: false,
      options: [{ code: 'm', labels: { 'pt-br': 'M' }, active: true }], catalogKind: null,
    });
    expect(changeFieldInput({ ...state, type: 'text' })).toEqual({ labels: { 'pt-br': 'Camiseta' }, options: null });
    expect(fieldSchema.safeParse(state).success).toBe(true);
    expect(fieldSchema.safeParse({ ...state, options: [] }).success).toBe(false);
    expect(fieldSchema.safeParse({ ...state, type: 'catalog' }).success).toBe(false);
  });

  it('turn a value into its wire form, with a date and a Correction only for an effective-dated field', () => {
    const dated = field({ key: 'office_days', type: 'number', effectiveDated: true });
    const state = { ...valueState({ value: '3', from: '2026-01-01', to: null }), value: '2', from: '2026-06-01', correction: true, reason: ' wrong ' };
    expect(setValueInput('e', 'r', dated, state)).toEqual({ entity: 'e', recordId: 'r', field: 'office_days', value: '2', from: '2026-06-01', correction: true, reason: 'wrong' });
    expect(setValueInput('e', 'r', field({ type: 'boolean' }), { ...valueState(null), value: 'false' })).toMatchObject({ value: false, from: null, correction: false });
    expect(setValueInput('e', 'r', field({ type: 'multi_option' }), { ...valueState({ value: ['a'], from: null, to: null }) })).toMatchObject({ value: ['a'] });
    expect(setValueInput('e', 'r', field({}), valueState(null))).toMatchObject({ value: null });
    expect(valueSchema.safeParse({ ...valueState(null), correction: true }).success).toBe(false);
  });
});
