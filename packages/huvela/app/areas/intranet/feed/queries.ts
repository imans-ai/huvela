/**
 * The feed's reads for the screens: the first page through `useHuvelaQuery` (so `HuvelaRegion`
 * renders its states), later pages appended by "Show more" with the cursor.
 */
import { type MaybeRefOrGetter, computed, ref, toValue } from 'vue';
import { useI18n } from '#imports';
import { useHuvelaQuery, useScreensFetch, watchScreenData } from '../../../kernel/screens';
import type { PublicationCard } from '../publications/types';
import { type ExternalCard, type FeedPage, type FeedTab, appendPage } from './types';

export interface FeedFilter {
  readonly tab?: FeedTab;
  readonly spaceId?: string;
}

export function useFeed(filter: MaybeRefOrGetter<FeedFilter>) {
  const { locale } = useI18n();
  const fetcher = useScreensFetch();
  const query = () => ({ tab: toValue(filter).tab, spaceId: toValue(filter).spaceId, locale: locale.value });
  const first = useHuvelaQuery<FeedPage>('/api/huvela/ui/intranet/feed', {
    query,
    isEmpty: page => !page.items.length && !page.pins.length && !page.confirmations.length && !page.entries?.length && !page.highlights?.length && !page.boardRemovals?.length,
  });
  const later = ref<PublicationCard[]>([]);
  const laterEntries = ref<ExternalCard[]>([]);
  const cursor = ref<string | null>(null);
  const loading = ref(false);
  watchScreenData(() => first.data, (page) => {
    later.value = [];
    laterEntries.value = [];
    cursor.value = page?.next ?? null;
  });
  const items = computed(() => appendPage(first.data?.items ?? [], later.value));
  const timeline = computed(() => [
    ...items.value.map(card => ({ id: card.id, at: card.publishedAt, card, entry: null })),
    ...[...(first.data?.entries ?? []), ...laterEntries.value].map(entry => ({ id: entry.id, at: entry.publishedAt, card: null, entry })),
  ].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id)));

  async function loadMore() {
    if (!cursor.value || loading.value) return;
    loading.value = true;
    try {
      const page = await fetcher('/api/huvela/ui/intranet/feed', { query: { ...query(), cursor: cursor.value } }) as FeedPage;
      later.value = appendPage(later.value, page.items);
      laterEntries.value.push(...(page.entries ?? []).filter(entry => !timeline.value.some(item => item.id === entry.id)));
      cursor.value = page.next;
    }
    finally {
      loading.value = false;
    }
  }

  return {
    first,
    get items() {
      return items.value;
    },
    get timeline() { return timeline.value; },
    get hasMore() {
      return cursor.value !== null;
    },
    get loading() {
      return loading.value;
    },
    loadMore,
  };
}
