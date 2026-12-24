/**
 * The rules of what an audit event and an access-log entry may hold (ADR 0011), as pure
 * functions: the action's form, no values of sensitive Data Classes in an audit event, and when
 * an access-log entry keeps the subjects' ids or only their count and the query that found them.
 */
import type { Id } from '../../ids';
import type { DataClass } from '../index';

/** A changed field as the audit module resolved it: its column name and Data Classes. */
export interface ResolvedField {
  readonly name: string;
  readonly classes: readonly DataClass[];
  readonly from?: unknown;
  readonly to?: unknown;
}

export type PlainValue = string | number | boolean | null;

export interface ShapedField {
  readonly name: string;
  readonly from?: PlainValue;
  readonly to?: PlainValue;
}

const ACTION = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9_]*){2,}$/;
const SOURCE = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
export const MAX_REASON_LENGTH = 2000;

/** The classes whose values never enter an audit event (the sensitive ones). */
const SENSITIVE: readonly DataClass[] = [
  'compensation', 'payroll_financial', 'disciplinary', 'health_occupational', 'health_clinical', 'protected', 'whistleblowing_identity',
  'payroll_restricted', 'compensation_planning', 'candidate_pay', 'talent',
];

/** Refuses an action that is not `<module>.<entity>.<past tense>` (`example.note.renamed`). */
export function checkAction(action: string): string {
  if (typeof action !== 'string' || !ACTION.test(action) || action.length > 120) {
    throw new TypeError(`An audit action is <module>.<entity>.<past tense>, such as "example.note.renamed", not "${String(action)}"`);
  }
  return action;
}

/** Refuses an Evidence source that is not `<module>.<thing>` (`documents.version`). */
export function checkSource(source: string): string {
  if (typeof source !== 'string' || !SOURCE.test(source) || source.length > 63) {
    throw new TypeError(`An Evidence source is <module>.<thing>, such as "documents.version", not "${String(source)}"`);
  }
  return source;
}

/** A reason is optional, trimmed, and bounded; an empty one is no reason. */
export function checkReason(reason: string | undefined): string | null {
  if (reason === undefined) return null;
  const trimmed = reason.trim();
  if (trimmed.length > MAX_REASON_LENGTH) throw new TypeError(`An audit reason has at most ${MAX_REASON_LENGTH} characters`);
  return trimmed === '' ? null : trimmed;
}

function plain(value: unknown, field: string): PlainValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  throw new TypeError(`The audit value of ${field} must be a string, a finite number, a boolean or null`);
}

/**
 * The fields of a change as stored: values are kept only for columns of no sensitive Data Class;
 * a value given for a sensitive column is refused, because audit events never hold one (ADR 0011).
 */
export function shapeFields(table: string, fields: readonly ResolvedField[]): ShapedField[] {
  if (fields.length === 0) throw new TypeError(`A change of ${table} names at least one field`);
  const seen = new Set<string>();
  return fields.map((field) => {
    if (seen.has(field.name)) throw new TypeError(`Field ${table}.${field.name} is named twice in one change`);
    seen.add(field.name);
    const hasValues = 'from' in field || 'to' in field;
    const sensitive = field.classes.filter(item => SENSITIVE.includes(item));
    if (hasValues && sensitive.length > 0) {
      throw new TypeError(`An audit event never holds values of ${table}.${field.name} (${sensitive.join(', ')}): name the field and leave the values in the row`);
    }
    return {
      name: field.name,
      ...('from' in field ? { from: plain(field.from, field.name) } : {}),
      ...('to' in field ? { to: plain(field.to, field.name) } : {}),
    };
  });
}

/**
 * The classes the access log records, without repeats: only the sensitive ones among those
 * returned, or every one of them when the read required a reason (`all`).
 */
export function loggedClasses(classes: readonly DataClass[], options: { all?: boolean } = {}): DataClass[] {
  return [...new Set(options.all ? classes : classes.filter(item => SENSITIVE.includes(item)))];
}

/** Above this many subjects an entry keeps their count and the query that found them, not their ids. */
export const MAX_LOGGED_IDS = 100;

export interface AccessSubjects<Q> {
  readonly ids: readonly Id[];
  readonly personIds?: readonly Id[];
  readonly query?: Q;
}

export interface ShapedSubjects<Q> {
  readonly subjectIds: readonly Id[] | null;
  readonly personIds: readonly Id[] | null;
  readonly subjectCount: number;
  readonly query: Q | null;
}

/**
 * The subjects of an access-log entry as stored: their ids (and the Persons') while there are at
 * most `MAX_LOGGED_IDS`; beyond that only the count and the query, which is then required.
 */
export function shapeSubjects<Q>(subjects: AccessSubjects<Q>): ShapedSubjects<Q> {
  const ids = [...new Set(subjects.ids)];
  const personIds = subjects.personIds === undefined ? null : [...new Set(subjects.personIds)];
  const query = subjects.query ?? null;
  if (ids.length > MAX_LOGGED_IDS) {
    if (query === null) throw new TypeError(`An access to more than ${MAX_LOGGED_IDS} subjects is logged with the query that found them`);
    return { subjectIds: null, personIds: null, subjectCount: ids.length, query };
  }
  return {
    subjectIds: ids,
    personIds: personIds !== null && personIds.length <= MAX_LOGGED_IDS ? personIds : null,
    subjectCount: ids.length,
    query,
  };
}

/** JSON with object keys sorted at every level, so equal content always hashes the same. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => (
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item
  ));
}
