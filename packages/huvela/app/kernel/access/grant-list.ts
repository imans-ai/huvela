/**
 * The pure part of the Grants list: its filters as the URL holds them and as the route takes them,
 * and the profiles whose shown name matches a search (the copy of a default profile's name is the
 * client's). No Nuxt or Vue runtime import.
 */
import { groupLabelKey } from './catalogue';
import { GRANT_FILTERS, type GrantFilterState, type GrantKind } from './forms';

/** The filters of the slideover. A `type`, so `ImansFilterSlideover` takes it. */
export type GrantFilters = {
  state: GrantFilterState;
  profileId: string | null;
  kind: GrantKind | null;
  legalEntityId: string | null;
};

export const EMPTY_GRANT_FILTERS: GrantFilters = { state: 'current', profileId: null, kind: null, legalEntityId: null };

export const GRANT_KINDS: readonly GrantKind[] = ['standard', 'temporary', 'break_glass'];

export const GRANT_PAGE_SIZES = [25, 50, 100] as const;

/** The list as the URL holds it. */
export interface GrantListState {
  readonly q: string;
  readonly filters: GrantFilters;
  readonly page: number;
  readonly pageSize: number;
}

type RawQuery = Readonly<Record<string, unknown>>;

function text(query: RawQuery, key: string): string | null {
  const raw = query[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' && value !== '' ? value : null;
}

/** The list's state from the route's query, anything unknown dropped. */
export function grantListFromQuery(query: RawQuery): GrantListState {
  const state = text(query, 'state');
  const kind = text(query, 'kind');
  const size = Number(text(query, 'size'));
  return {
    q: text(query, 'q') ?? '',
    filters: {
      state: (GRANT_FILTERS as readonly string[]).includes(state ?? '') ? state as GrantFilterState : EMPTY_GRANT_FILTERS.state,
      profileId: text(query, 'profile'),
      kind: (GRANT_KINDS as readonly string[]).includes(kind ?? '') ? kind as GrantKind : null,
      legalEntityId: text(query, 'entity'),
    },
    page: Math.max(1, Math.trunc(Number(text(query, 'page') ?? 1)) || 1),
    pageSize: (GRANT_PAGE_SIZES as readonly number[]).includes(size) ? size : GRANT_PAGE_SIZES[0],
  };
}

/** The route query of a list state, defaults left out so the plain list has a plain URL. */
export function grantListQuery(state: GrantListState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.q.trim() !== '') query.q = state.q.trim();
  if (state.filters.state !== EMPTY_GRANT_FILTERS.state) query.state = state.filters.state;
  if (state.filters.profileId) query.profile = state.filters.profileId;
  if (state.filters.kind) query.kind = state.filters.kind;
  if (state.filters.legalEntityId) query.entity = state.filters.legalEntityId;
  if (state.page !== 1) query.page = String(state.page);
  if (state.pageSize !== GRANT_PAGE_SIZES[0]) query.size = String(state.pageSize);
  return query;
}

/** How many filters differ from the plain list, for the toolbar's chip. */
export function activeFilterCount(filters: GrantFilters): number {
  return (Object.keys(EMPTY_GRANT_FILTERS) as (keyof GrantFilters)[]).filter(key => filters[key] !== EMPTY_GRANT_FILTERS[key]).length;
}

/** Whether a search or a filter narrows the list, so that nothing found is "no results", not "no Grants". */
export function narrowed(state: GrantListState): boolean {
  return state.q.trim() !== '' || activeFilterCount(state.filters) > 0;
}

/** The ids of the profiles whose shown name holds the search, any case. */
export function profileMatches<P extends { readonly id: string }>(profiles: readonly P[], search: string, name: (profile: P) => string): string[] {
  const term = search.trim().toLocaleLowerCase();
  if (term === '') return [];
  return profiles.filter(profile => name(profile).toLocaleLowerCase().includes(term)).map(profile => profile.id);
}

/** What `GET /grants` takes for a list state and the profiles its search matches. */
export function grantSearchParams(state: GrantListState, matches: readonly string[]): Record<string, string | number | undefined> {
  return {
    q: state.q.trim() || undefined,
    profileMatches: matches.length > 0 ? matches.join(',') : undefined,
    state: state.filters.state,
    profileId: state.filters.profileId ?? undefined,
    kind: state.filters.kind ?? undefined,
    legalEntityId: state.filters.legalEntityId ?? undefined,
    page: state.page,
    pageSize: state.pageSize,
  };
}

/**
 * The days a Grant runs, as it was given (first and last day, UTC days as access decides them), or
 * null for break-glass, which runs by the hour.
 */
export function grantDays(grant: { readonly kind: GrantKind; readonly startsAt: string; readonly endsAt: string | null }): { from: string; until: string | null } | null {
  if (grant.kind === 'break_glass') return null;
  const until = grant.endsAt === null ? null : new Date(Date.parse(grant.endsAt) - 86_400_000).toISOString().slice(0, 10);
  return { from: grant.startsAt.slice(0, 10), until };
}

/**
 * The name of the area that issued a Grant, as the capability catalogue names each module's group;
 * its module code when no group names it.
 */
export function areaName(area: string, t: (key: string) => string, te: (key: string) => boolean): string {
  const key = groupLabelKey(area);
  return te(key) ? t(key) : area;
}
