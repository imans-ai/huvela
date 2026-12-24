/**
 * What every list read of the screens API shares: the query values a list page sends (`q`, comma
 * lists of codes or ids, a period as first and last day, `page` and `pageSize`), the page it
 * answers, and the search that ignores case and accents. Pure: no I/O.
 *
 * A read that already holds every row the viewer may see (after the access projection) filters and
 * pages them with `searchWords`, `matchesWords` and `pageOf`; a read over a large table pages in SQL
 * and answers the same `ListPage`.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { LocalDate } from '../time';

export const LIST_PAGE_SIZE = { default: 25, max: 100 } as const;

/** One page of a list: the rows, how many match over every page, and the page. */
export interface ListPage<T> {
  readonly items: readonly T[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

/** `?q=`, `?page=` and `?pageSize=` of a list read, to spread into its zod object. */
export const listParams = {
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(100_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(LIST_PAGE_SIZE.max).optional(),
};

/** A comma list of the given codes (`?state=open,closed`); absent or empty means any. */
export function listOf<const T extends string>(values: readonly [T, ...T[]]) {
  return z.string().max(2000).optional()
    .transform(value => (value ? [...new Set(value.split(',').map(item => item.trim()).filter(item => item !== ''))] : []))
    .pipe(z.array(z.enum(values)));
}

/** A comma list of free values (ids, actor ids, action codes); absent or empty means any. */
export const listOfText = z.string().max(8000).optional()
  .transform(value => (value ? [...new Set(value.split(',').map(item => item.trim()).filter(item => item !== ''))] : []))
  .pipe(z.array(z.string().min(1).max(200)).max(200));

/** A comma list of ids; absent or empty means any. */
export const listOfIds = z.string().max(8000).optional()
  .transform(value => (value ? [...new Set(value.split(',').map(item => item.trim()).filter(item => item !== ''))] : []))
  .pipe(z.array(Id.schema).max(200));

/** The first and the last day of a period, inclusive (`?from=&to=`). */
export const periodParams = {
  from: LocalDate.schema.optional(),
  to: LocalDate.schema.optional(),
};

/** Case and accents removed, spaces collapsed: what both sides of a search compare. */
export function foldForSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** The words of a search, folded; none for an empty search. */
export function searchWords(q: string | null | undefined): string[] {
  return foldForSearch(q ?? '').split(' ').filter(word => word !== '');
}

/** Whether every word appears in one of the fields (no words matches everything). */
export function matchesWords(words: readonly string[], ...fields: readonly (string | null | undefined)[]): boolean {
  if (words.length === 0) return true;
  const haystack = fields.filter((field): field is string => typeof field === 'string' && field !== '').map(foldForSearch).join(' ');
  return words.every(word => haystack.includes(word));
}

/** Whether a day (or the day of an instant) falls in the period; no bound means open on that side. */
export function inPeriod(day: string, period: { readonly from?: string | null; readonly to?: string | null }): boolean {
  const date = day.slice(0, 10);
  return (!period.from || date >= period.from) && (!period.to || date <= period.to);
}

/** The page and page size a list read uses for its input. */
export function pageWindow(input: { readonly page?: number | null; readonly pageSize?: number | null }): { page: number; pageSize: number } {
  const pageSize = Math.min(LIST_PAGE_SIZE.max, Math.max(1, Math.trunc(input.pageSize ?? LIST_PAGE_SIZE.default)));
  return { page: Math.max(1, Math.trunc(input.page ?? 1)), pageSize };
}

/** One page of rows already filtered and ordered. */
export function pageOf<T>(rows: readonly T[], input: { readonly page?: number | null; readonly pageSize?: number | null }): ListPage<T> {
  const { page, pageSize } = pageWindow(input);
  return { items: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pageSize };
}
