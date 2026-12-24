/**
 * The state of a list page: its search, filters and page, held in the URL so a filtered list is a
 * link, and what the page hands the toolbar, the filter slideover, the footer and its read.
 *
 * ```ts
 * const list = useHuvelaListState({
 *   filters: { state: { kind: 'values' }, period: { kind: 'period' } },
 *   defaults: { state: ['open'] },
 * });
 * const rows = useHuvelaList<ListPage<RequestRow>>('/api/huvela/ui/governance/requests', list);
 * ```
 *
 * The rules (writing the URL, counting, clearing, what the read takes) are the pure functions of
 * `./list-state.ts`; this file binds them to the route.
 */
import { type ComputedRef, type MaybeRefOrGetter, type Ref, type WritableComputedRef, computed, ref, toValue, watch } from 'vue';
import { navigateTo, useRoute } from '#imports';
import {
  LIST_PAGE_SIZES, type ListFilterSpec, type ListFilters, type ListRequest, type ListState, countFilters, defaultFilters, isNarrowed, listRequest,
  readListState, writeListQuery,
} from './list-state';
import { type HuvelaQuery, type QueryParams, useHuvelaQuery } from './query';

export interface HuvelaListOptions<S extends ListFilterSpec> {
  /** The filters, by key (see `./list-state.ts` for the kinds). */
  readonly filters: S;
  /** Values other than the neutral one (nothing chosen, no period, off); also what "Clear filters" restores. */
  readonly defaults?: Partial<ListFilters<S>>;
  /** The page size when the URL names none; one of `LIST_PAGE_SIZES`. Default 25. */
  readonly pageSize?: number;
}

export interface HuvelaListState<S extends ListFilterSpec> {
  /** The search box's text (`v-model:search`); written to `?q=` a moment after typing stops. */
  readonly q: Ref<string>;
  /** The applied filters, for `ImansFilterSlideover`'s `v-model:filters`; setting them returns to page 1. */
  readonly filters: WritableComputedRef<ListFilters<S>>;
  /** What "Clear filters" restores, for the slideover's `empty-filters`. */
  readonly defaults: ListFilters<S>;
  /** Filters away from their default, for the toolbar's `filter-count`. */
  readonly filterCount: ComputedRef<number>;
  /** Whether the search or a filter away from its default narrows the list: nothing found is then "no results", not "empty". */
  readonly narrowed: ComputedRef<boolean>;
  /** 1-based, for `ImansListFooter`. */
  readonly page: WritableComputedRef<number>;
  readonly pageSize: WritableComputedRef<number>;
  readonly pageSizes: readonly number[];
  /** Drops the search and every filter, back to page 1 (`ImansNoResults`' "Clear filters"). */
  clear(): void;
  /** What the list read takes: `q`, the filters, `page` and `pageSize`. */
  readonly query: ComputedRef<ListRequest>;
}

const TYPING_MS = 300;

/** The list state of the current page, synced to the URL. */
export function useHuvelaListState<S extends ListFilterSpec>(options: HuvelaListOptions<S>): HuvelaListState<S> {
  const route = useRoute();
  const pageSize = LIST_PAGE_SIZES.includes(options.pageSize ?? 0) ? options.pageSize! : LIST_PAGE_SIZES[0]!;
  const defaults = defaultFilters(options.filters, options.defaults);
  const state = computed(() => readListState(options.filters, defaults, route.query, pageSize));

  function update(patch: Partial<ListState<S>>): void {
    const next = { ...state.value, ...patch };
    void navigateTo({ query: writeListQuery(options.filters, defaults, next, pageSize, route.query) }, { replace: true });
  }

  const q = ref(state.value.q);
  let typing: ReturnType<typeof setTimeout> | undefined;
  watch(q, (value) => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      if (value.trim() !== state.value.q) update({ q: value, page: 1 });
    }, TYPING_MS);
  });
  watch(() => state.value.q, (value) => {
    if (value !== q.value.trim()) q.value = value;
  });

  return {
    q,
    filters: computed({
      get: () => state.value.filters,
      set: value => update({ filters: value, page: 1 }),
    }),
    defaults,
    filterCount: computed(() => countFilters(options.filters, defaults, state.value.filters)),
    narrowed: computed(() => isNarrowed(options.filters, defaults, state.value)),
    page: computed({
      get: () => state.value.page,
      set: value => update({ page: value }),
    }),
    pageSize: computed({
      get: () => state.value.pageSize,
      set: value => update({ pageSize: value, page: 1 }),
    }),
    pageSizes: LIST_PAGE_SIZES,
    clear() {
      clearTimeout(typing);
      q.value = '';
      update({ q: '', filters: defaultFilters(options.filters, options.defaults), page: 1 });
    },
    query: computed(() => listRequest(options.filters, state.value)),
  };
}

/** One page of a list read: the rows, how many match over every page, and the page. */
export interface ListPage<T> {
  readonly items: readonly T[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

/** What a list read needs of a list state. */
export interface ListReadState {
  readonly query: ComputedRef<ListRequest>;
  readonly narrowed: ComputedRef<boolean>;
}

/**
 * Reads one page of a list for its state; `P` is the route's response, a `ListPage` (with what else
 * the route adds, such as the options of a filter). The list is `empty` only when nothing narrows
 * it and it has no rows; a narrowed list with no rows is `ready` with no items, for
 * `ImansNoResults`. `extra` adds query values of the page's own (a reason, a date).
 */
export function useHuvelaList<P extends ListPage<unknown>>(
  path: MaybeRefOrGetter<string>,
  list: ListReadState,
  extra?: MaybeRefOrGetter<QueryParams | undefined>,
): HuvelaQuery<P> {
  return useHuvelaQuery<P>(path, {
    query: () => ({ ...list.query.value, ...toValue(extra) }),
    isEmpty: page => page.total === 0 && !list.narrowed.value,
  });
}
