<script setup lang="ts">
/**
 * The Directory (`/huvela/directory`): everyone with the Permission searches colleagues by name,
 * Job or unit and opens a card. One card per person, listing each of their relationships in the
 * viewer's scope; a person under a Visibility Restriction is never listed. The search, the kind
 * filter and the page live in the URL. A future manager sees who is joining their team at the top.
 * Works on a phone: one column of large cards. A Host User linked to no Person sees only whom their
 * Grants reach, and an empty state that explains it when that is nobody.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { DIRECTORY_KINDS, DirectoryCardSummary, type DirectoryKind, type DirectoryQuery, IncomingColleagues, useDirectory } from '../../../areas/people';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.people.nav.directory' }],
  permission: 'huvela.directory.view',
});

const { t } = useI18n();
const route = useRoute();

const PAGE_SIZES = [24, 48, 96];
const ALL = '__all__';

function queryValue(key: string): string | null {
  const raw = route.query[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value ? String(value) : null;
}

function updateQuery(patch: Record<string, string | number | undefined>): void {
  const next: Record<string, string | number> = {};
  for (const [key, value] of Object.entries({ ...route.query, ...patch })) {
    if (value !== undefined && value !== null && value !== '') next[key] = value as string | number;
  }
  void navigateTo({ query: next }, { replace: true });
}

const search = ref(queryValue('q') ?? '');
let typing: ReturnType<typeof setTimeout> | undefined;
watch(search, (value) => {
  clearTimeout(typing);
  typing = setTimeout(() => updateQuery({ q: value.trim() || undefined, page: undefined }), 250);
});
watch(() => queryValue('q'), (value) => {
  if ((value ?? '') !== search.value.trim()) search.value = value ?? '';
});

const kind = computed<string>({
  get: () => (DIRECTORY_KINDS.includes(queryValue('kind') as DirectoryKind) ? queryValue('kind')! : ALL),
  set: value => updateQuery({ kind: value === ALL ? undefined : value, page: undefined }),
});
const kindItems = computed(() => [
  { value: ALL, label: t('huvela.people.directory.list.every_kind') },
  ...DIRECTORY_KINDS.map(value => ({ value, label: t(`huvela.people.directory.kinds.${value}`) })),
]);
const page = computed({
  get: () => Math.max(1, Number(queryValue('page') ?? 1) || 1),
  set: (value: number) => updateQuery({ page: value === 1 ? undefined : value }),
});
const pageSize = computed({
  get: () => {
    const value = Number(queryValue('size') ?? PAGE_SIZES[0]);
    return PAGE_SIZES.includes(value) ? value : PAGE_SIZES[0]!;
  },
  set: (value: number) => updateQuery({ size: value === PAGE_SIZES[0] ? undefined : value }),
});

const listQuery = computed<DirectoryQuery>(() => ({
  text: queryValue('q') ?? '',
  unitId: queryValue('unit'),
  legalEntityId: null,
  kind: kind.value === ALL ? null : kind.value as DirectoryKind,
  page: page.value,
  pageSize: pageSize.value,
}));
const directory = useDirectory(listQuery);
const isEmptyList = computed(() => directory.status === 'empty');

function clear(): void {
  search.value = '';
  updateQuery({ q: undefined, kind: undefined, unit: undefined, page: undefined });
}

// A Host User linked to no Person sees only whom their Grants reach: their empty page says why.
const empty = computed(() => {
  if (directory.data?.viewerLinked === false) {
    return {
      icon: 'i-lucide-user-x',
      title: t('huvela.people.directory.unlinked.title'),
      description: t('huvela.people.directory.unlinked.description'),
    };
  }
  return {
    icon: 'i-lucide-book-user',
    title: t('huvela.people.directory.list.empty.title'),
    description: t('huvela.people.directory.list.empty.description'),
  };
});
</script>

<template>
  <ImansPage
    id="huvela-directory"
    width="wide"
  >
    <template #toolbar>
      <ImansToolbar
        v-model:search="search"
        :search-placeholder="t('huvela.people.directory.list.search')"
        :hidden="isEmptyList"
      >
        <template #filters>
          <USelect
            v-model="kind"
            :items="kindItems"
            :aria-label="t('huvela.people.directory.list.kind')"
          />
        </template>
        <template #actions>
          <UButton
            to="/huvela/directory/org-chart"
            :label="t('huvela.people.directory.list.org_chart')"
            icon="i-lucide-network"
            color="neutral"
            variant="outline"
          />
        </template>
      </ImansToolbar>
    </template>
    <div class="flex flex-col gap-6">
      <IncomingColleagues />
      <HuvelaRegion
        :query="directory"
        :empty="empty"
      >
        <template #default="{ data }">
          <p
            class="sr-only"
            aria-live="polite"
          >
            {{ t('huvela.people.directory.list.count', { count: data.total }) }}
          </p>
          <ImansNoResults
            v-if="data.items.length === 0"
            :title="t('huvela.people.directory.list.no_results.title')"
            :description="t('huvela.people.directory.list.no_results.description')"
            @clear-filters="clear"
          />
          <ul
            v-else
            class="grid grid-cols-1 gap-2 @3xl:grid-cols-2 @6xl:grid-cols-3"
            :aria-label="t('huvela.people.nav.directory')"
          >
            <li
              v-for="card in data.items"
              :key="card.personId"
            >
              <DirectoryCardSummary :card="card" />
            </li>
          </ul>
          <div
            v-if="data.total > data.pageSize"
            class="mt-4"
          >
            <ImansListFooter
              v-model:page="page"
              v-model:page-size="pageSize"
              :total="data.total"
              :page-size-options="PAGE_SIZES"
            />
          </div>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
