/**
 * The recognition screens' reads and commands, one composable per route. The wall's first page
 * goes through `useHuvelaQuery` (so `HuvelaRegion` renders its states); later pages are appended by
 * "Show more" with the cursor.
 */
import { type MaybeRefOrGetter, computed, ref, toValue } from 'vue';
import { type QueryParams, useHuvelaCommand, useHuvelaQuery, useScreensFetch, watchScreenData } from '../../kernel/screens';
import { appendCards } from './labels';
import type {
  AnniversaryDisplay, CelebrationScope, CelebrationsView, MinePage, ModerationQueue, Preference, RecognitionCard, RecognitionSettings,
  RecognitionSettingsView, RecogniseInput, ReportReason, WallPage,
} from './types';

const BASE = '/api/huvela/ui/recognition';

/** The wall for a filter; `narrowed` says whether a filter is away from its default, so nothing found is "no results", not "empty". */
export function useWall(query: MaybeRefOrGetter<QueryParams>, narrowed: () => boolean = () => false) {
  const fetcher = useScreensFetch();
  const first = useHuvelaQuery<WallPage>(`${BASE}/wall`, { query, isEmpty: page => page.enabled && page.items.length === 0 && !narrowed() });
  const later = ref<RecognitionCard[]>([]);
  const cursor = ref<string | null>(null);
  const loading = ref(false);
  watchScreenData(() => first.data, (page) => {
    later.value = [];
    cursor.value = page?.next ?? null;
  });
  const items = computed(() => appendCards(first.data?.items ?? [], later.value));

  async function loadMore() {
    if (!cursor.value || loading.value) return;
    loading.value = true;
    try {
      const page = await fetcher(`${BASE}/wall`, { query: { ...toValue(query), cursor: cursor.value } }) as WallPage;
      later.value = appendCards(later.value, page.items);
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
    get hasMore() {
      return cursor.value !== null;
    },
    get loading() {
      return loading.value;
    },
    loadMore,
  };
}

export function useMine() {
  return useHuvelaQuery<MinePage>(`${BASE}/mine`);
}

export function useCelebrations(window: MaybeRefOrGetter<{ from: string; to: string }>) {
  return useHuvelaQuery<CelebrationsView>(`${BASE}/celebrations`, { query: () => toValue(window), isEmpty: view => view.items.length === 0 });
}

export function useModerationQueue() {
  return useHuvelaQuery<ModerationQueue>(`${BASE}/moderation`, { isEmpty: queue => queue.reported.length === 0 && queue.hidden.length === 0 });
}

export function useRecognitionSettings() {
  return useHuvelaQuery<RecognitionSettingsView>(`${BASE}/settings`);
}

/** The commands on one Recognition, by its id. */
export function useRecognitionCommands(id: MaybeRefOrGetter<string>) {
  const path = (action: string) => () => `${BASE}/recognitions/${toValue(id)}/${action}`;
  return {
    withdraw: useHuvelaCommand<Record<string, never>, { id: string }>('POST', path('withdraw')),
    hide: useHuvelaCommand<Record<string, never>, { id: string }>('POST', path('hide')),
    answer: useHuvelaCommand<{ allow: boolean }, RecognitionCard>('POST', path('answer')),
    report: useHuvelaCommand<{ reason: ReportReason; note: string | null }, { id: string }>('POST', path('report')),
    moderate: useHuvelaCommand<{ decision: 'hide' | 'keep'; reason: string }, { id: string }>('POST', path('moderate')),
  };
}

export function useRecognise() {
  return useHuvelaCommand<RecogniseInput, RecognitionCard>('POST', `${BASE}/recognitions`);
}

export function useSetPreference() {
  return useHuvelaCommand<{ show?: Preference | null; anniversary?: AnniversaryDisplay }, { show: Preference | null; anniversary: AnniversaryDisplay; version: number }>('PATCH', `${BASE}/preference`);
}

export function useSaveSettings() {
  return useHuvelaCommand<{ wallOn: boolean; defaultPreference: Preference; allowance: number; celebrationScope: CelebrationScope }, RecognitionSettings>('PATCH', `${BASE}/settings`);
}
