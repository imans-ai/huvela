/**
 * The catalogue's reads for the screens: one composable per route.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaQuery } from '../../../kernel/screens';
import type { CatalogView, MyRequestScope, MyRequestsView, ServiceView } from './types';

const BASE = '/api/huvela/ui/services';

/** The Services the viewer may use, grouped, with the featured ones. */
export function useServiceCatalog() {
  return useHuvelaQuery<CatalogView>(`${BASE}/catalog`, {
    isEmpty: view => view.linked && view.categories.length === 0 && !view.bulletins?.length,
  });
}

/** One Service the viewer may use. */
export function useService(key: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<ServiceView>(() => `${BASE}/catalog/${encodeURIComponent(toValue(key))}`);
}

/** One page of the viewer's requests from every area, newest first. */
export function useMyRequests(scope: MaybeRefOrGetter<MyRequestScope>, cursor: MaybeRefOrGetter<string | null>) {
  return useHuvelaQuery<MyRequestsView>(`${BASE}/my-requests`, {
    query: () => ({ scope: toValue(scope), cursor: toValue(cursor) ?? undefined }),
    isEmpty: view => view.linked && view.items.length === 0 && view.unavailable.length === 0 && toValue(cursor) === null,
  });
}
