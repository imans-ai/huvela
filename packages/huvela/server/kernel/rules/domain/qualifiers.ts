/**
 * Qualified Rule Parameters: a parameter may declare a closed qualifier schema,
 * such as a salary floor per Job and weekly-hours band. A source then offers rows, each naming some
 * qualifiers and a value; the resolver picks the row that matches the relationship on the date and
 * answers a scalar with that row as provenance.
 *
 * - A schema names each qualifier (snake_case) with its kind: `code` (one of a closed list of
 *   codes), `id` (a record another module owns, such as a Job, as an opaque id) or `integer`
 *   (between a minimum and a maximum, such as a hire month).
 * - A row matches when every qualifier it names equals the value asked; a qualifier it does not
 *   name matches anything. No matching row is "missing"; more than one is "overlapping". The
 *   resolver answers `needs_review` and `conflict` for them: there is no specificity ranking.
 * - A parameter with no qualifiers takes plain values only; a qualified one takes a plain value
 *   (the same for everyone) or `{ rows }`.
 *
 * Pure: no I/O.
 */
import { HuvelaError } from '../../errors';
import { Id } from '../../ids';
import { type RuleValue, type RuleValueType, decodeRuleValue, encodeRuleValue, parseRuleValue } from './values';

/** How one qualifier is written. */
export type QualifierSpec
  = | { readonly kind: 'code'; readonly values: readonly string[] }
    | { readonly kind: 'id' }
    | { readonly kind: 'integer'; readonly min: number; readonly max: number };

/** A parameter's closed qualifier schema, by qualifier name. */
export type QualifierSchema = Readonly<Record<string, QualifierSpec>>;

/** Qualifier values: of a request (the relationship's Job, its hours band) or of a row. */
export type QualifierValues = Readonly<Record<string, string | number>>;

/** One row of a qualified value. */
export interface QualifiedRow {
  readonly qualifiers: QualifierValues;
  readonly value: RuleValue;
}

/** The rows a source offers for a qualified parameter. */
export interface QualifiedRows {
  readonly rows: readonly QualifiedRow[];
}

/** What a source holds for a parameter: one value for everyone, or rows when the parameter is qualified. */
export type RuleEntry = RuleValue | QualifiedRows;

/** What reading or writing an entry needs to know of its parameter. */
export interface EntryParameter {
  readonly key: string;
  readonly type: RuleValueType;
  readonly qualifiers: QualifierSchema;
}

const NAME = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
const CODE = /^[a-z0-9][a-z0-9_.-]*$/;
const MAX_ROWS = 500;

/** Checks a declared schema; a fault is a programming error at boot. */
export function checkQualifierSchema(key: string, schema: QualifierSchema): QualifierSchema {
  const checked: Record<string, QualifierSpec> = {};
  for (const [name, spec] of Object.entries(schema)) {
    if (!NAME.test(name)) throw new Error(`Rule Parameter ${key}: the qualifier "${name}" is not snake_case`);
    if (spec.kind === 'code') {
      if (spec.values.length === 0 || spec.values.some(value => !CODE.test(value)) || new Set(spec.values).size !== spec.values.length) {
        throw new Error(`Rule Parameter ${key}: the qualifier ${name} needs a list of distinct codes`);
      }
      checked[name] = Object.freeze({ kind: 'code', values: Object.freeze([...spec.values]) });
    }
    else if (spec.kind === 'integer') {
      if (!Number.isSafeInteger(spec.min) || !Number.isSafeInteger(spec.max) || spec.min > spec.max) {
        throw new Error(`Rule Parameter ${key}: the qualifier ${name} needs whole bounds, the minimum first`);
      }
      checked[name] = Object.freeze({ kind: 'integer', min: spec.min, max: spec.max });
    }
    else if (spec.kind === 'id') {
      checked[name] = Object.freeze({ kind: 'id' });
    }
    else {
      throw new Error(`Rule Parameter ${key}: the qualifier ${name} has no known kind`);
    }
  }
  return Object.freeze(checked);
}

type Path = readonly (string | number)[];

function refusedAt(path: Path, code: string, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.rules.errors.${code}`;
  return new HuvelaError('invalid_input', {
    i18nKey,
    params,
    message: `rules: ${code} at ${path.join('.')}`,
    details: { issues: [{ path: [...path], code, message: i18nKey }] },
  });
}

const isRecord = (raw: unknown): raw is Record<string, unknown> => typeof raw === 'object' && raw !== null && !Array.isArray(raw);

function qualifierValue(spec: QualifierSpec, raw: unknown): string | number | null {
  if (spec.kind === 'code') return typeof raw === 'string' && spec.values.includes(raw) ? raw : null;
  if (spec.kind === 'integer') return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= spec.min && raw <= spec.max ? raw : null;
  if (typeof raw !== 'string') return null;
  const parsed = Id.schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Qualifier values checked against a schema: an unknown name or a value of the wrong kind is
 * `invalid_input` on the field at `path`. Names come back in a fixed order.
 */
export function parseQualifierValues(schema: QualifierSchema, raw: unknown, path: Path = ['qualifiers']): QualifierValues {
  if (raw === undefined || raw === null) return {};
  if (!isRecord(raw)) throw refusedAt(path, 'qualifiers');
  const values: Record<string, string | number> = {};
  for (const name of Object.keys(raw).sort()) {
    const spec = schema[name];
    if (!spec) throw refusedAt([...path, name], 'qualifier_unknown', { qualifier: name });
    const value = qualifierValue(spec, raw[name]);
    if (value === null) throw refusedAt([...path, name], 'qualifier_value', { qualifier: name });
    values[name] = value;
  }
  return values;
}

const qualifiersKey = (qualifiers: QualifierValues) => JSON.stringify(Object.keys(qualifiers).sort().map(name => [name, qualifiers[name]]));

/** Whether an entry is a set of rows rather than one value. */
export function isQualifiedRows(entry: RuleEntry | null): entry is QualifiedRows {
  return typeof entry === 'object' && entry !== null && 'rows' in entry;
}

function valueAt(type: RuleValueType, raw: unknown, path: Path): RuleValue {
  try {
    return parseRuleValue(type, raw);
  }
  catch (error) {
    if (!(error instanceof HuvelaError)) throw error;
    throw refusedAt(path, `value_${type}`);
  }
}

/**
 * An entry for a parameter in its normal wire form: a value of the parameter's type, or, for a
 * qualified parameter, `{ rows: [{ qualifiers, value }] }` with at least one row and no two rows
 * naming the same qualifiers. Anything else is `invalid_input` on the field `value` (or inside it).
 */
export function parseRuleEntry(parameter: EntryParameter, raw: unknown): RuleEntry {
  const qualified = Object.keys(parameter.qualifiers).length > 0;
  if (!isRecord(raw) || !('rows' in raw)) return parseRuleValue(parameter.type, raw);
  if (!qualified) throw refusedAt(['value'], 'rows_unqualified');
  const rows = raw.rows;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_ROWS) throw refusedAt(['value', 'rows'], 'rows_required');
  const seen = new Set<string>();
  const parsed: QualifiedRow[] = rows.map((row: unknown, index) => {
    const at: Path = ['value', 'rows', index];
    if (!isRecord(row)) throw refusedAt(at, 'rows_required');
    const qualifiers = parseQualifierValues(parameter.qualifiers, row.qualifiers ?? {}, [...at, 'qualifiers']);
    const key = qualifiersKey(qualifiers);
    if (seen.has(key)) throw refusedAt([...at, 'qualifiers'], 'row_repeated');
    seen.add(key);
    return { qualifiers, value: valueAt(parameter.type, row.value, [...at, 'value']) };
  });
  return { rows: parsed };
}

/** An entry as stored in a text column: a value's wire form, or the rows as JSON. */
export function encodeRuleEntry(entry: RuleEntry): string {
  if (!isQualifiedRows(entry)) return encodeRuleValue(entry);
  return JSON.stringify({ rows: entry.rows.map(row => ({ qualifiers: row.qualifiers, value: encodeRuleValue(row.value) })) });
}

/** A stored entry read back by its parameter. */
export function decodeRuleEntry(parameter: EntryParameter, stored: string): RuleEntry {
  if (Object.keys(parameter.qualifiers).length > 0 && stored.startsWith('{"rows":')) {
    const { rows } = JSON.parse(stored) as { rows: { qualifiers: QualifierValues; value: string }[] };
    return { rows: rows.map(row => ({ qualifiers: row.qualifiers, value: decodeRuleValue(parameter.type, row.value) })) };
  }
  return decodeRuleValue(parameter.type, stored);
}

/** The indexes of the rows that match the qualifier values asked, in row order. */
export function matchingRows(rows: readonly QualifiedRow[], asked: QualifierValues): number[] {
  const matches: number[] = [];
  rows.forEach((row, index) => {
    if (Object.entries(row.qualifiers).every(([name, value]) => asked[name] === value)) matches.push(index);
  });
  return matches;
}
