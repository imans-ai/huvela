/**
 * The shapes `GET /api/huvela/ui/nav/search` answers and what the search page makes of them. Pure
 * (no Nuxt), so it is tested alone. Client code never imports server code (ADR 0010).
 */

/** One result: where it leads and what kind of record it is. */
export interface SearchHitView {
  readonly title: string;
  /** A path under `/huvela`. */
  readonly href: string;
  readonly kind: string;
}

/** One source's group: what it found, or that it could not answer. */
export type SearchGroupView
  = | { readonly key: string; readonly labelKey: string; readonly state: 'found'; readonly hits: readonly SearchHitView[]; readonly more: boolean }
    | { readonly key: string; readonly labelKey: string; readonly state: 'unavailable' };

export interface SearchResponse {
  readonly text: string;
  readonly groups: readonly SearchGroupView[];
}

/** What the page shows of a search, from the groups alone. */
export interface SearchOutcome {
  readonly found: readonly Extract<SearchGroupView, { state: 'found' }>[];
  readonly unavailable: readonly SearchGroupView[];
}

/** Splits the groups into the ones with results and the ones that could not answer. Pure. */
export function outcomeOf(response: SearchResponse): SearchOutcome {
  return {
    found: response.groups.filter((group): group is Extract<SearchGroupView, { state: 'found' }> => group.state === 'found'),
    unavailable: response.groups.filter(group => group.state === 'unavailable'),
  };
}

/** Shortest text worth searching; the server answers nothing for less. */
export const MIN_SEARCH_TEXT = 2;

/** Whether `text` is long enough to search. */
export function searchable(text: string): boolean {
  return [...text.trim()].length >= MIN_SEARCH_TEXT;
}
