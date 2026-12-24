/**
 * The typing of Custom Field values, pure: what each of the eight types accepts on the wire, how a
 * value is written into the typed columns of `custom_field_value` and read back. A value is `null`
 * when it is empty, which clears it.
 *
 * | Type | Wire value | Column |
 * | --- | --- | --- |
 * | `text` | a string, at most 2000 characters | `value_text` |
 * | `number` | a number or a decimal string, kept exact | `value_number` |
 * | `date` | `YYYY-MM-DD` | `value_date` |
 * | `boolean` | `true` or `false` | `value_boolean` |
 * | `option` | the code of an active option | `value_code` |
 * | `multi_option` | distinct codes of active options | `value_codes` |
 * | `person` | a Person id | `value_person_id` |
 * | `catalog` | the code of an item of the field's Catalog Kind | `value_code` |
 */
import { Id } from '../../ids';
import { LocalDate } from '../../time';

export type FieldType = 'text' | 'number' | 'date' | 'boolean' | 'option' | 'multi_option' | 'person' | 'catalog';

/** A value as screens send and receive it. */
export type FieldValue = string | boolean | readonly string[];

/** The typed columns of a value row. */
export interface StoredValue {
  readonly valueText: string | null;
  readonly valueNumber: string | null;
  readonly valueDate: LocalDate | null;
  readonly valueBoolean: boolean | null;
  readonly valueCode: string | null;
  readonly valueCodes: readonly string[] | null;
  readonly valuePersonId: Id | null;
}

/** What a field needs to type a value: its type and the codes of its options still offered. */
export interface TypedField {
  readonly type: FieldType;
  readonly activeOptions?: readonly string[];
}

/** The rule a refused value breaks, named after the type (`value_number`). */
export type ValueRefusal
  = | 'value_text'
    | 'value_number'
    | 'value_date'
    | 'value_boolean'
    | 'value_option'
    | 'value_person'
    | 'value_catalog';

const MAX_TEXT = 2000;
const DECIMAL = /^[+-]?(\d+)(?:\.(\d+))?$/;
const CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const EMPTY: StoredValue = {
  valueText: null,
  valueNumber: null,
  valueDate: null,
  valueBoolean: null,
  valueCode: null,
  valueCodes: null,
  valuePersonId: null,
};

/** A decimal written without sign noise, leading zeros or trailing fractional zeros (`-0012.50` → `-12.5`). */
function canonicalDecimal(text: string): string | null {
  const match = DECIMAL.exec(text.trim());
  if (!match) return null;
  const negative = text.trim().startsWith('-');
  const whole = match[1]!.replace(/^0+(?=\d)/, '');
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  const body = fraction ? `${whole}.${fraction}` : whole;
  return negative && body !== '0' ? `-${body}` : body;
}

const isEmpty = (raw: unknown) => raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '') || (Array.isArray(raw) && raw.length === 0);

/**
 * Types a value for a field: the value to store (`null` clears it), or the rule it breaks. A
 * catalog code is checked here for its shape only; whether the item exists on the date is the
 * module's question.
 */
export function parseFieldValue(field: TypedField, raw: unknown): { value: FieldValue | null } | { refused: ValueRefusal } {
  if (isEmpty(raw)) return { value: null };
  const options = new Set(field.activeOptions ?? []);
  switch (field.type) {
    case 'text': {
      if (typeof raw !== 'string' || raw.trim().length > MAX_TEXT) return { refused: 'value_text' };
      return { value: raw.trim() };
    }
    case 'number': {
      const text = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : typeof raw === 'string' ? raw : '';
      const decimal = /e/i.test(text) ? null : canonicalDecimal(text);
      return decimal === null ? { refused: 'value_number' } : { value: decimal };
    }
    case 'date':
      return typeof raw === 'string' && LocalDate.is(raw) ? { value: raw } : { refused: 'value_date' };
    case 'boolean':
      return typeof raw === 'boolean' ? { value: raw } : { refused: 'value_boolean' };
    case 'option':
      return typeof raw === 'string' && options.has(raw) ? { value: raw } : { refused: 'value_option' };
    case 'multi_option': {
      if (!Array.isArray(raw) || !raw.every(code => typeof code === 'string' && options.has(code))) return { refused: 'value_option' };
      if (new Set(raw).size !== raw.length) return { refused: 'value_option' };
      return { value: [...(raw as string[])] };
    }
    case 'person': {
      if (typeof raw !== 'string') return { refused: 'value_person' };
      try {
        return { value: Id.parse(raw) };
      }
      catch {
        return { refused: 'value_person' };
      }
    }
    case 'catalog':
      return typeof raw === 'string' && CODE.test(raw.trim()) ? { value: raw.trim() } : { refused: 'value_catalog' };
  }
}

/** The typed columns for a value already typed by `parseFieldValue`; all empty for `null`. */
export function encodeFieldValue(type: FieldType, value: FieldValue | null): StoredValue {
  if (value === null) return EMPTY;
  switch (type) {
    case 'text':
      return { ...EMPTY, valueText: value as string };
    case 'number':
      return { ...EMPTY, valueNumber: value as string };
    case 'date':
      return { ...EMPTY, valueDate: LocalDate.parse(value as string) };
    case 'boolean':
      return { ...EMPTY, valueBoolean: value as boolean };
    case 'option':
    case 'catalog':
      return { ...EMPTY, valueCode: value as string };
    case 'multi_option':
      return { ...EMPTY, valueCodes: [...(value as readonly string[])] };
    case 'person':
      return { ...EMPTY, valuePersonId: Id.parse(value as string) };
  }
}

/** A stored value read back for its type; `null` when the row holds none. */
export function decodeFieldValue(type: FieldType, row: Partial<StoredValue>): FieldValue | null {
  switch (type) {
    case 'text':
      return row.valueText ?? null;
    case 'number':
      return row.valueNumber === null || row.valueNumber === undefined ? null : canonicalDecimal(String(row.valueNumber));
    case 'date':
      return row.valueDate ?? null;
    case 'boolean':
      return row.valueBoolean ?? null;
    case 'option':
    case 'catalog':
      return row.valueCode ?? null;
    case 'multi_option':
      return row.valueCodes && row.valueCodes.length > 0 ? [...row.valueCodes] : null;
    case 'person':
      return row.valuePersonId ?? null;
  }
}
