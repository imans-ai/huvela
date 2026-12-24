/**
 * The pure half of `useHuvelaListState` (`./list.ts`): how a list page's search, filters and page are
 * written in the URL, read back, counted, cleared and sent to a list read of the screens API. No
 * Nuxt or Vue runtime import.
 *
 * A list declares its filters once, by key:
 *
 * - `values`: a set of codes, states or ids (`ImansMultiSelect`, `ImansTreeMultiSelect`), a
 *   `string[]`. Nothing chosen means any. In the URL a comma list (`?state=open,closed`); sent as
 *   the same comma list.
 * - `value`: one choice or none (a worklist, "linked or not"), a `string | null`.
 * - `period`: a range of days (`ImansDateRangePicker`), `{ start, end } | null` with both ends at
 *   local midnight. In the URL `?period=2026-01-01..2026-01-31`; sent as `from` and `to`, the first
 *   and the last day, inclusive. A list has at most one period.
 * - `flag`: on or off (`USwitch`), a `boolean`. In the URL `?param=1`; sent as `'true'` when on.
 *
 * A value equal to the list's default is left out of the URL, so the plain list has a plain URL; a
 * `values` filter emptied where its default is not empty is written `any`.
 */

/** The page sizes every list offers in its footer. */
export const LIST_PAGE_SIZES: readonly number[] = [25, 50, 100];

/** A range of days as `ImansDateRangePicker` speaks it: both ends at local midnight. */
export type ListPeriod = { start: Date; end: Date };

/** How one filter is held. `param` is its name in the URL (the key by default). */
export type ListFilterField
  = | { readonly kind: 'values'; readonly param?: string }
    | { readonly kind: 'value'; readonly param?: string }
    | { readonly kind: 'period'; readonly param?: string }
    | { readonly kind: 'flag'; readonly param?: string };

export type ListFilterSpec = Readonly<Record<string, ListFilterField>>;

/** The value of one filter, by its kind. */
export type FilterValue<F extends ListFilterField>
  = F extends { kind: 'values' } ? string[]
    : F extends { kind: 'value' } ? string | null
      : F extends { kind: 'period' } ? ListPeriod | null
        : boolean;

/** The filters of a list: a `type`, so `ImansFilterSlideover` takes it as its `v-model:filters`. */
export type ListFilters<S extends ListFilterSpec> = { -readonly [K in keyof S]: FilterValue<S[K]> };

/** The list as the URL holds it. */
export interface ListState<S extends ListFilterSpec> {
  readonly q: string;
  readonly filters: ListFilters<S>;
  readonly page: number;
  readonly pageSize: number;
}

/** What a list read of the screens API takes. */
export type ListRequest = Record<string, string | number | undefined>;

type RawQuery = Readonly<Record<string, unknown>>;

const ANY = 'any';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function text(query: RawQuery, key: string): string | null {
  const raw = query[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' && value !== '' ? value : null;
}

const paramOf = (key: string, field: ListFilterField) => field.param ?? key;

/** The neutral value of a filter of this kind. */
function neutral(field: ListFilterField): unknown {
  if (field.kind === 'values') return [];
  if (field.kind === 'flag') return false;
  return null;
}

/** The filters' defaults, every filter present: the declared defaults over the neutral values. */
export function defaultFilters<S extends ListFilterSpec>(spec: S, defaults: Partial<ListFilters<S>> = {}): ListFilters<S> {
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(spec)) {
    const given = (defaults as Record<string, unknown>)[key];
    out[key] = given === undefined ? neutral(field) : copy(given);
  }
  return out as ListFilters<S>;
}

function copy(value: unknown): unknown {
  if (Array.isArray(value)) return [...(value as unknown[])];
  if (value && typeof value === 'object' && 'start' in value && 'end' in value) {
    const period = value as ListPeriod;
    return { start: new Date(period.start), end: new Date(period.end) };
  }
  return value;
}

/** `YYYY-MM-DD` of a local-midnight date. */
export function dayOf(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The local-midnight date of a `YYYY-MM-DD`, or null. */
export function dateOf(day: string): Date | null {
  if (!DAY.test(day)) return null;
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const value = new Date(year, month - 1, date);
  return value.getFullYear() === year && value.getMonth() === month - 1 && value.getDate() === date ? value : null;
}

function samePeriod(a: ListPeriod | null, b: ListPeriod | null): boolean {
  if (a === null || b === null) return a === b;
  return dayOf(a.start) === dayOf(b.start) && dayOf(a.end) === dayOf(b.end);
}

function sameValues(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every(value => b.includes(value));
}

/** Whether a filter holds its default. */
function isDefault(field: ListFilterField, value: unknown, fallback: unknown): boolean {
  if (field.kind === 'values') return sameValues(value as string[], fallback as string[]);
  if (field.kind === 'period') return samePeriod(value as ListPeriod | null, fallback as ListPeriod | null);
  return value === fallback;
}

function readFilter(field: ListFilterField, raw: string | null, fallback: unknown): unknown {
  if (raw === null) return copy(fallback);
  switch (field.kind) {
    case 'values':
      return raw === ANY ? [] : [...new Set(raw.split(',').map(item => item.trim()).filter(item => item !== ''))];
    case 'value':
      return raw;
    case 'flag':
      return raw === '1' || raw === 'true';
    case 'period': {
      const [from, to] = raw.split('..');
      const start = dateOf(from ?? '');
      const end = dateOf(to ?? '');
      if (!start || !end) return copy(fallback);
      return start <= end ? { start, end } : { start: end, end: start };
    }
  }
}

function writeFilter(field: ListFilterField, value: unknown): string | null {
  switch (field.kind) {
    case 'values': {
      const list = value as string[];
      return list.length > 0 ? list.join(',') : ANY;
    }
    case 'value':
      return (value as string | null) ?? ANY;
    case 'flag':
      return value ? '1' : '0';
    case 'period': {
      const period = value as ListPeriod | null;
      return period ? `${dayOf(period.start)}..${dayOf(period.end)}` : ANY;
    }
  }
}

/** The list's state from the route's query; anything unknown or malformed falls back to its default. */
export function readListState<S extends ListFilterSpec>(spec: S, defaults: ListFilters<S>, query: RawQuery, pageSize: number): ListState<S> {
  const filters: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(spec)) {
    const raw = text(query, paramOf(key, field));
    const fallback = (defaults as Record<string, unknown>)[key];
    filters[key] = field.kind === 'value' && raw === ANY ? null : readFilter(field, raw, fallback);
  }
  const size = Number(text(query, 'size'));
  return {
    q: text(query, 'q') ?? '',
    filters: filters as ListFilters<S>,
    page: Math.max(1, Math.trunc(Number(text(query, 'page') ?? 1)) || 1),
    pageSize: LIST_PAGE_SIZES.includes(size) ? size : pageSize,
  };
}

/** The route query of a list state, defaults left out. `others` keeps the page's own keys (`?item=`). */
export function writeListQuery<S extends ListFilterSpec>(spec: S, defaults: ListFilters<S>, state: ListState<S>, pageSize: number, others: RawQuery = {}): Record<string, string> {
  const owned = new Set(['q', 'page', 'size', ...Object.entries(spec).map(([key, field]) => paramOf(key, field))]);
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(others)) {
    const kept = text(others, key);
    if (!owned.has(key) && kept !== null && value !== undefined) query[key] = kept;
  }
  if (state.q.trim() !== '') query.q = state.q.trim();
  for (const [key, field] of Object.entries(spec)) {
    const value = (state.filters as Record<string, unknown>)[key];
    if (isDefault(field, value, (defaults as Record<string, unknown>)[key])) continue;
    const written = writeFilter(field, value);
    if (written !== null) query[paramOf(key, field)] = written;
  }
  if (state.page !== 1) query.page = String(state.page);
  if (state.pageSize !== pageSize) query.size = String(state.pageSize);
  return query;
}

/** How many filters differ from their default, for the toolbar's chip. The search is not counted. */
export function countFilters<S extends ListFilterSpec>(spec: S, defaults: ListFilters<S>, filters: ListFilters<S>): number {
  return Object.entries(spec).filter(([key, field]) => !isDefault(field, (filters as Record<string, unknown>)[key], (defaults as Record<string, unknown>)[key])).length;
}

/**
 * Whether the viewer narrowed the list (a search, or a filter away from its default), so that
 * nothing found is "no results" with "Clear filters", not the list's empty state. A list at its
 * defaults with nothing in it is empty, even when a default narrows (open requests only): clearing
 * would only bring the same defaults back.
 */
export function isNarrowed<S extends ListFilterSpec>(spec: S, defaults: ListFilters<S>, state: ListState<S>): boolean {
  return state.q.trim() !== '' || countFilters(spec, defaults, state.filters) > 0;
}

/** What the list read takes for a state: `q`, each filter by its key (a period as `from` and `to`), `page` and `pageSize`. */
export function listRequest<S extends ListFilterSpec>(spec: S, state: ListState<S>): ListRequest {
  const request: ListRequest = { q: state.q.trim() || undefined, page: state.page, pageSize: state.pageSize };
  for (const [key, field] of Object.entries(spec)) {
    const value = (state.filters as Record<string, unknown>)[key];
    switch (field.kind) {
      case 'values': {
        const list = value as string[];
        request[key] = list.length > 0 ? list.join(',') : undefined;
        break;
      }
      case 'value':
        request[key] = (value as string | null) ?? undefined;
        break;
      case 'flag':
        request[key] = value ? 'true' : undefined;
        break;
      case 'period': {
        const period = value as ListPeriod | null;
        request.from = period ? dayOf(period.start) : undefined;
        request.to = period ? dayOf(period.end) : undefined;
        break;
      }
    }
  }
  return request;
}
