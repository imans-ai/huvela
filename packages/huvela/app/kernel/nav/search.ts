/**
 * The client half of search: the one composable the search page calls.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../screens';
import type { SearchResponse } from './search-view';

export { MIN_SEARCH_TEXT, outcomeOf, searchable } from './search-view';
export type { SearchGroupView, SearchHitView, SearchOutcome, SearchResponse } from './search-view';

/**
 * The results of searching `text` in every source, or only in `group` (the page's "more of
 * this"). Empty when no source found anything and none failed.
 */
export function useSearchResults(text: MaybeRefOrGetter<string>, group?: MaybeRefOrGetter<string | undefined>): HuvelaQuery<SearchResponse> {
  return useHuvelaQuery<SearchResponse>('/api/huvela/ui/nav/search', {
    query: () => ({ text: toValue(text), groups: toValue(group) }),
    isEmpty: response => response.groups.length === 0,
  });
}
