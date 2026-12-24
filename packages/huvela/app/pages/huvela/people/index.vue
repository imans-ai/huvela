<script setup lang="ts">
/**
 * The specialist list of people (`/huvela/people`): search by the names a person goes by or a
 * Person Code, the worklists and filters other groups contribute, sorting and paging, all answered
 * by the server inside the viewer's population, so the list stays fast with thousands of people.
 * The list grammar: search on `?q=`, and the worklist, the contributed filters and the order in a
 * filter slideover, all in the URL, so a filtered list is a link a colleague can open.
 *
 * Frames read here: `peopleWorklists()` (a worklist is asked of the server by id, and is a named
 * view the slideover offers first), `peopleFilters()` (each control renders its own labelled field,
 * gets `modelValue`, one value or a comma list, and `label`, and emits `update:modelValue`) and
 * `peopleColumns()` (each cell gets `value` and `personId`). A table at wide widths, large rows on
 * a phone.
 */
import { computed, ref } from 'vue';
import { PersonAvatar } from '../../../kernel/people-port';
import { HuvelaRegion, type ListFilterField, useHuvelaListState } from '../../../kernel/screens';
import {
  type PeopleListQuery, type PeopleListRow, PersonChip, batchLinkFrom, peopleColumns, peopleFilterParams, peopleFilters, peopleWorklists, usePeopleList,
} from '../../../areas/people';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.people.nav.people' }],
  permission: 'huvela.people.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.people.manage'));
/** "Change these people": a Movement Batch from what the list shows. */
const canChange = computed(() => session.can('huvela.movements.manage'));

const SORTS = ['name_asc', 'name_desc', 'created_desc'] as const;
type Sort = (typeof SORTS)[number];
const DEFAULT_SORT: Sort = 'name_asc';
/** A select item cannot carry an empty value: "everyone" stands for no worklist. */
const EVERYONE = '__everyone__';

const worklists = peopleWorklists();
const filterControls = peopleFilters();
const columns = peopleColumns();

/** The list's filters: the worklist, the order and one `value` per contributed filter, under its short URL name. */
const params = peopleFilterParams(filterControls.map(control => control.id));
const spec: Record<string, ListFilterField & { kind: 'value' }> = {
  worklist: { kind: 'value' },
  sort: { kind: 'value' },
  ...Object.fromEntries(filterControls.map(control => [control.id, { kind: 'value' as const, param: params[control.id] }])),
};
const list = useHuvelaListState({ filters: spec, defaults: { sort: DEFAULT_SORT } });
const filtersOpen = ref(false);

const sortOf = (value: string | null | undefined): Sort => SORTS.find(item => item === value) ?? DEFAULT_SORT;
const listQuery = computed<PeopleListQuery>(() => {
  const applied = list.filters.value;
  const given: Record<string, string> = {};
  for (const control of filterControls) {
    const value = applied[control.id];
    if (value) given[control.id] = value;
  }
  const sort = sortOf(applied.sort);
  return {
    text: String(list.query.value.q ?? ''),
    worklist: applied.worklist ?? null,
    filters: given,
    sort: sort === 'created_desc' ? 'created' : 'name',
    direction: sort === 'name_asc' ? 'asc' : 'desc',
    page: list.page.value,
    pageSize: list.pageSize.value,
  };
});
const people = usePeopleList(listQuery);

const worklistItems = computed(() => [
  { value: EVERYONE, label: t('huvela.people.identity_persons.list.everyone') },
  ...worklists.map(item => ({ value: item.id, label: t(item.labelKey) })),
]);
const sortItems = computed(() => SORTS.map(value => ({ value, label: t(`huvela.people.identity_persons.list.sorts.${value}`) })));

const tableColumns = computed(() => [
  { accessorKey: 'displayName', header: t('huvela.people.identity_persons.list.columns.name') },
  { accessorKey: 'personCode', header: t('huvela.people.identity_persons.list.columns.person_code') },
  ...columns.map(column => ({ id: column.id, header: t(column.labelKey) })),
  { accessorKey: 'createdAt', header: t('huvela.people.identity_persons.list.columns.created') },
]);

const empty = computed(() => ({
  icon: 'i-lucide-users',
  title: t('huvela.people.identity_persons.list.empty.title'),
  description: canManage.value ? t('huvela.people.identity_persons.list.empty.description') : t('huvela.people.identity_persons.list.empty.description_view'),
  ...(canManage.value ? { actionLabel: t('huvela.people.identity_persons.list.new'), actionTo: '/huvela/people/new' } : {}),
}));
const isEmptyList = computed(() => !list.narrowed.value && people.data?.total === 0);
const recordOf = (row: PeopleListRow) => `/huvela/people/${row.id}`;
</script>

<template>
  <ImansPage
    id="huvela-people"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.people.identity_persons.list.search')"
        :filter-count="list.filterCount.value"
        :hidden="isEmptyList"
        @filter="filtersOpen = true"
      >
        <template #actions>
          <UButton
            v-if="canChange && (listQuery.worklist !== null || Object.keys(listQuery.filters).length > 0)"
            :to="batchLinkFrom({ worklist: listQuery.worklist, filters: listQuery.filters })"
            :label="t('huvela.people.movements_batches.list.change_these')"
            icon="i-lucide-layers"
            color="neutral"
            variant="outline"
          />
          <UButton
            v-if="canManage"
            to="/huvela/people/new"
            :label="t('huvela.people.identity_persons.list.new')"
            icon="i-lucide-user-plus"
            color="primary"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="people"
      :empty="empty"
    >
      <template #default="{ data }">
        <p
          class="sr-only"
          aria-live="polite"
        >
          {{ t('huvela.people.identity_persons.list.count', { count: data.total }) }}
        </p>
        <ImansNoResults
          v-if="data.items.length === 0"
          :title="t('huvela.people.identity_persons.list.no_results.title')"
          :description="t('huvela.people.identity_persons.list.no_results.description')"
          :action-label="t('huvela.people.identity_persons.list.clear_filters')"
          @clear-filters="list.clear()"
        />
        <template v-else>
          <UTable
            class="hidden @3xl:block"
            :data="[...data.items]"
            :columns="tableColumns"
            :caption="t('huvela.people.nav.people')"
            :on-select="(_event: Event, row: { original: PeopleListRow }) => navigateTo(recordOf(row.original))"
          >
            <template #displayName-cell="{ row }">
              <div class="flex flex-col">
                <PersonChip
                  :person-id="row.original.id"
                  :name="row.original.displayName"
                  :to="recordOf(row.original)"
                />
                <span
                  v-if="row.original.formalName && row.original.formalName !== row.original.displayName"
                  class="ps-8 text-sm text-muted"
                >
                  {{ row.original.formalName }}
                </span>
              </div>
            </template>
            <template #personCode-cell="{ row }">
              <span class="tabular-nums">{{ row.original.personCode ?? '—' }}</span>
            </template>
            <template #createdAt-cell="{ row }">
              {{ format.instant(row.original.createdAt, { dateStyle: 'medium' }) }}
            </template>
            <template
              v-for="column in columns"
              :key="column.id"
              #[`${column.id}-cell`]="{ row }"
            >
              <component
                :is="column.component"
                :value="row.original.columns[column.id]"
                :person-id="row.original.id"
              />
            </template>
          </UTable>
          <ul
            class="flex flex-col @3xl:hidden"
            :aria-label="t('huvela.people.nav.people')"
          >
            <li
              v-for="row in data.items"
              :key="row.id"
              class="border-b border-default last:border-b-0"
            >
              <NuxtLink
                :to="recordOf(row)"
                class="flex min-h-16 items-center justify-between gap-3 rounded-md py-2 focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span class="flex min-w-0 items-center gap-3">
                  <PersonAvatar
                    :person-id="row.id"
                    :name="row.displayName"
                    size="md"
                    aria-hidden="true"
                  />
                  <span class="flex min-w-0 flex-col">
                    <span class="truncate font-medium text-highlighted">{{ row.displayName }}</span>
                    <span
                      v-if="row.personCode"
                      class="text-sm text-muted tabular-nums"
                    >{{ row.personCode }}</span>
                  </span>
                </span>
                <UIcon
                  name="i-lucide-chevron-right"
                  class="size-5 shrink-0 text-muted"
                  aria-hidden="true"
                />
              </NuxtLink>
            </li>
          </ul>
        </template>
      </template>
    </HuvelaRegion>
    <!-- On a short viewport (a phone on its side) a pinned footer would take the rows' room, so the
         footer scrolls with the list there and stays pinned everywhere else. -->
    <div
      v-if="(people.data?.total ?? 0) > 0"
      class="mt-4 hidden [@media(max-height:32rem)]:block"
    >
      <ImansListFooter
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="people.data?.total ?? 0"
        :page-size-options="[...list.pageSizes]"
      />
    </div>
    <template
      v-if="(people.data?.total ?? 0) > 0"
      #footer
    >
      <div class="[@media(max-height:32rem)]:hidden">
        <ImansListFooter
          v-model:page="list.page.value"
          v-model:page-size="list.pageSize.value"
          :total="people.data?.total ?? 0"
          :page-size-options="[...list.pageSizes]"
        />
      </div>
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.people.identity_persons.list.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField
          v-if="worklists.length > 0"
          :label="t('huvela.people.identity_persons.list.worklist')"
          :description="t('huvela.people.identity_persons.list.worklist_help')"
        >
          <USelect
            :model-value="draft.worklist ?? EVERYONE"
            :items="worklistItems"
            class="w-full"
            @update:model-value="(value: string) => draft.worklist = value === EVERYONE ? null : value"
          />
        </UFormField>
        <component
          :is="control.component"
          v-for="control in filterControls"
          :key="control.id"
          :model-value="draft[control.id] ?? ''"
          :label="t(control.labelKey)"
          @update:model-value="(value: string) => draft[control.id] = value || null"
        />
        <UFormField :label="t('huvela.people.identity_persons.list.sort')">
          <USelect
            :model-value="sortOf(draft.sort)"
            :items="sortItems"
            class="w-full"
            @update:model-value="(value: string) => draft.sort = sortOf(value)"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
  </ImansPage>
</template>
