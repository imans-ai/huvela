/**
 * Pack-typed pay records as pure rules: the part of a Tax Profile, a Pay Declaration, Employer Pay
 * Settings and a Tax Allocation that a Country Pack defines. No I/O.
 *
 * A pack describes each record as a list of fields (so a form is drawn from the description and
 * the server stays the only place that checks) and checks a proposed part against it. A country
 * whose pack implements none has empty descriptions: the records exist, with Organization Custom
 * Fields and Documents, and their pack part stays empty ("records only").
 */

/** The records whose part a pack types. */
export const RECORD_KINDS = ['tax_profile', 'declaration', 'employer_legal_entity', 'employer_establishment', 'tax_allocation'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/** One field of a pack part. */
export interface RecordField {
  readonly key: string;
  readonly kind: 'boolean' | 'code' | 'digits' | 'decimal' | 'text' | 'year';
  /** The codes of a `code` field. */
  readonly options?: readonly string[];
  readonly required: boolean;
  /** Digits of a `digits` field, or the longest text. */
  readonly length?: number;
  /** For a `decimal`: the lowest and highest value. */
  readonly min?: number;
  readonly max?: number;
  /** The copy key of the field's label, under the pack's own copy. */
  readonly labelKey: string;
  /** Shown only when another boolean field is true. */
  readonly when?: string;
}

/** A pack's description of one record (a declaration has one per kind). */
export interface RecordDescription {
  readonly kind: RecordKind;
  /** A declaration's kind (`other_employers_remuneration`); `null` for the other records. */
  readonly code: string | null;
  readonly labelKey: string;
  readonly fields: readonly RecordField[];
  /** The points this description leaves for a specialist (needs-validation codes). */
  readonly needsValidation: readonly string[];
}

export interface RecordIssue {
  readonly field: readonly string[];
  readonly labelKey: string;
}

const KEY = 'huvela.pay.tax.errors';
const DECIMAL = /^-?\d{1,12}(?:\.\d{1,6})?$/;

/**
 * Checks a proposed part against a description: only the described fields are kept, each of its
 * kind, the required ones present (a field shown `when` another is true is required only then).
 */
export function checkPart(description: RecordDescription | null, raw: unknown): { readonly value: Readonly<Record<string, string | boolean>>; readonly issues: readonly RecordIssue[] } {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  if (description === null) {
    return Object.keys(input).length === 0 ? { value: {}, issues: [] } : { value: {}, issues: [{ field: ['packData'], labelKey: `${KEY}.records_only` }] };
  }
  const value: Record<string, string | boolean> = {};
  const issues: RecordIssue[] = [];
  const issue = (key: string, rule: string) => issues.push({ field: ['packData', key], labelKey: `${KEY}.${rule}` });
  for (const field of description.fields) {
    const shown = field.when === undefined || input[field.when] === true;
    const given = input[field.key];
    const empty = given === undefined || given === null || given === '';
    if (!shown || empty) {
      if (shown && field.required && field.kind !== 'boolean') issue(field.key, 'required');
      if (field.kind === 'boolean' && shown) value[field.key] = given === true;
      continue;
    }
    switch (field.kind) {
      case 'boolean':
        if (typeof given !== 'boolean') issue(field.key, 'boolean');
        else value[field.key] = given;
        break;
      case 'code':
        if (typeof given !== 'string' || !(field.options ?? []).includes(given)) issue(field.key, 'code');
        else value[field.key] = given;
        break;
      case 'digits': {
        const digits = typeof given === 'string' ? given.replace(/\D/g, '') : typeof given === 'number' ? String(given) : '';
        if (digits.length === 0 || (field.length !== undefined && digits.length !== field.length)) issue(field.key, 'digits');
        else value[field.key] = digits;
        break;
      }
      case 'decimal': {
        const text = typeof given === 'number' ? String(given) : typeof given === 'string' ? given.trim().replace(',', '.') : '';
        const number = Number(text);
        if (!DECIMAL.test(text) || (field.min !== undefined && number < field.min) || (field.max !== undefined && number > field.max)) issue(field.key, 'decimal');
        else value[field.key] = text;
        break;
      }
      case 'year': {
        const text = typeof given === 'number' ? String(given) : typeof given === 'string' ? given.trim() : '';
        if (!/^\d{4}$/.test(text)) issue(field.key, 'year');
        else value[field.key] = text;
        break;
      }
      default: {
        const text = typeof given === 'string' ? given.trim() : '';
        if (text.length === 0 || (field.length !== undefined && text.length > field.length)) issue(field.key, 'text');
        else value[field.key] = text;
      }
    }
  }
  return { value, issues };
}
