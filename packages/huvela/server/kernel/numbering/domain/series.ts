/**
 * Number Series declarations (ADR 0013): what a series is called, which values scope it and how
 * its numbers are written. Pure: allocation is the store's job (`../store.ts`).
 */

/** Values that scope a series, such as `{ legalEntityId, year }`. */
export type ScopeValues<S extends string> = { readonly [K in S]: string | number };

export interface NumberSeries<S extends string = string> {
  /** `<module>.<series>`, such as `approvals.protocol`. */
  readonly code: string;
  /** The names of the values that start a new count, in order; empty for one count per Organization. */
  readonly scope: readonly S[];
  /** How a number is written: `{seq}` or `{seq:6}` (zero-padded to six digits) and `{<scope name>}`. */
  readonly format: string;
  /** The first number of every scope. Default 1. */
  readonly start: number;
}

export interface NumberSeriesDeclaration<S extends string> {
  readonly code: string;
  readonly scope?: readonly S[];
  readonly format: string;
  readonly start?: number;
}

const CODE = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const SCOPE_NAME = /^[a-z][a-zA-Z0-9]*$/;
const PLACEHOLDER = /\{([a-zA-Z]+)(?::(\d{1,2}))?\}/g;

/**
 * Declares a series. Refuses a code that is not `<module>.<series>`, a format without `{seq}`,
 * and a placeholder that names no scope value.
 *
 * ```ts
 * export const protocol = defineNumberSeries({ code: 'approvals.protocol', scope: ['year'], format: '{year}/{seq:6}' });
 * // nextNumber(ctx, protocol, { year: 2026 }) → "2026/000001"
 * ```
 */
export function defineNumberSeries<const S extends string = never>(declaration: NumberSeriesDeclaration<S>): NumberSeries<S> {
  const { code, format } = declaration;
  const scope = [...(declaration.scope ?? [])];
  const start = declaration.start ?? 1;
  if (!CODE.test(code)) throw new TypeError(`A number series code is <module>.<series>, not "${code}"`);
  if (new Set(scope).size !== scope.length || scope.some(name => !SCOPE_NAME.test(name) || name === 'seq')) {
    throw new TypeError(`Number series ${code} has invalid or repeated scope names: ${scope.join(', ')}`);
  }
  if (!Number.isSafeInteger(start) || start < 0) throw new TypeError(`Number series ${code} starts at a whole number`);
  let hasSeq = false;
  for (const [, name] of format.matchAll(PLACEHOLDER)) {
    if (name === 'seq') hasSeq = true;
    else if (!(scope as string[]).includes(name!)) throw new TypeError(`Number series ${code} formats {${name}}, which is not in its scope`);
  }
  if (!hasSeq) throw new TypeError(`Number series ${code} has no {seq} in its format`);
  return Object.freeze({ code, scope: Object.freeze(scope), format, start });
}

function checkedValues<S extends string>(series: NumberSeries<S>, values: ScopeValues<S>): Record<string, string> {
  const given = Object.keys(values ?? {});
  const extra = given.filter(name => !(series.scope as readonly string[]).includes(name));
  const missing = series.scope.filter(name => !given.includes(name));
  if (extra.length > 0 || missing.length > 0) {
    throw new TypeError(`Number series ${series.code} is scoped by [${series.scope.join(', ')}]; got [${given.join(', ')}]`);
  }
  return Object.fromEntries(series.scope.map(name => [name, String(values[name])]));
}

/** The canonical text of a scope: the row key of its count. */
export function scopeKey<S extends string>(series: NumberSeries<S>, values: ScopeValues<S>): string {
  const checked = checkedValues(series, values);
  return series.scope.map(name => `${name}=${encodeURIComponent(checked[name]!)}`).join(';');
}

/** A number as the series writes it. */
export function formatNumber<S extends string>(series: NumberSeries<S>, values: ScopeValues<S>, sequence: number): string {
  const checked = checkedValues(series, values);
  return series.format.replace(PLACEHOLDER, (_match, name: string, width?: string) =>
    name === 'seq' ? String(sequence).padStart(Number(width ?? 0), '0') : checked[name]!);
}
