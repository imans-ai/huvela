<script setup lang="ts">
/**
 * People › Change requests (`/huvela/people/change-requests`): HR's queue of Personal Data Change
 * Requests in the viewer's population, newest first, with those waiting for the viewer's own
 * decision marked. The list grammar: search by the Person's name, filters for state (open by
 * default), field group and the day sent in a slideover, all in the URL. A row opens the request in
 * a slideover (`?request=<id>`, also where the approvals decision panel and the notification link):
 * the request beside the data in force, its evidence and the decision, which needs a comment and so
 * stays in the panel. The row menu opens the request or the Person Record.
 */
import { computed, ref } from 'vue';
import {
  ChangeRequestPanel, PERSONAL_DATA_GROUPS, PERSONAL_DATA_TAB, QUEUE_DEFAULTS, QUEUE_FILTERS, QUEUE_STATES, type QueueItem, changeRequestColor,
  useChangeRequestQueue,
} from '../../../areas/people';
import { HuvelaRegion, HuvelaTable, useHuvelaListState } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.people.nav.change_requests' }],
  permission: 'huvela.people.manage',
});

const { t } = useI18n();
const format = useImansFormat();
const route = useRoute();
const KEY = 'huvela.people.identity_personal_data';
const list = useHuvelaListState({ filters: QUEUE_FILTERS, defaults: QUEUE_DEFAULTS });
const queue = useChangeRequestQueue(list);
const filtersOpen = ref(false);
const today = new Date();

const selected = computed(() => (typeof route.query.request === 'string' ? route.query.request : null));
const detailOpen = computed({
  get: () => selected.value !== null,
  set: (value: boolean) => {
    if (!value) close();
  },
});
const stateItems = computed(() => QUEUE_STATES.map(value => ({ value, label: t(`${KEY}.queue.filters.${value}`) })));
const groupItems = computed(() => PERSONAL_DATA_GROUPS.map(value => ({ value, label: t(`${KEY}.groups.${value}.title`) })));

const columns = computed(() => [
  { accessorKey: 'personName', header: t(`${KEY}.queue.columns.person`) },
  { accessorKey: 'group', header: t(`${KEY}.queue.columns.group`) },
  { accessorKey: 'state', header: t(`${KEY}.queue.columns.state`) },
  { accessorKey: 'submittedAt', header: t(`${KEY}.queue.columns.sent`) },
  { id: 'actions', header: '' },
]);

const sentOn = (item: QueueItem) => format.date((item.submittedAt ?? item.createdAt).slice(0, 10));

function open(item: QueueItem): void {
  void navigateTo({ query: { ...route.query, request: item.id } });
}

function close(): void {
  const query = { ...route.query };
  delete query.request;
  void navigateTo({ query });
}

function rowActions(item: QueueItem) {
  return [[
    { label: t(`${KEY}.queue.open`), icon: 'i-lucide-panel-right-open', onSelect: () => open(item) },
    { label: t(`${KEY}.queue.open_record`), icon: 'i-lucide-user', to: { path: `/huvela/people/${item.personId}`, query: { tab: PERSONAL_DATA_TAB } } },
  ]];
}

const empty = computed(() => ({
  icon: 'i-lucide-file-pen-line',
  title: t(`${KEY}.queue.empty.title`),
  description: t(`${KEY}.queue.empty.description`),
}));
</script>

<template>
  <ImansPage
    id="huvela-people-change-requests"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t(`${KEY}.queue.search`)"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      />
    </template>
    <HuvelaRegion
      :query="queue"
      :empty="empty"
    >
      <template #default="{ data }">
        <ImansNoResults
          v-if="data.items.length === 0"
          :action-label="t(`${KEY}.queue.clear_filters`)"
          @clear-filters="list.clear()"
        />
        <HuvelaTable
          v-else
          :data="data.items"
          :caption="t('huvela.people.nav.change_requests')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.people.nav.change_requests')"
              :on-select="(_event: Event, row: { original: QueueItem }) => open(row.original)"
            >
              <template #personName-cell="{ row }">
                <div class="flex flex-col">
                  <button
                    type="button"
                    class="self-start rounded-md text-start font-medium text-highlighted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    :aria-label="t(`${KEY}.queue.open_named`, { name: row.original.personName })"
                    @click.stop="open(row.original)"
                  >
                    {{ row.original.personName }}
                  </button>
                  <span
                    v-if="row.original.waitingForYou"
                    class="text-sm text-primary"
                  >{{ t(`${KEY}.queue.waiting_for_you`) }}</span>
                </div>
              </template>
              <template #group-cell="{ row }">
                {{ t(`${KEY}.groups.${row.original.group}.title`) }}
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :label="t(`${KEY}.states.${row.original.state}`)"
                  :color="changeRequestColor(row.original.state)"
                  variant="subtle"
                />
              </template>
              <template #submittedAt-cell="{ row }">
                {{ sentOn(row.original) }}
              </template>
              <template #actions-cell="{ row }">
                <div
                  class="flex justify-end"
                  @click.stop
                >
                  <UDropdownMenu
                    :items="rowActions(row.original)"
                    :content="{ align: 'end' }"
                  >
                    <ImansIconButton
                      icon="i-lucide-ellipsis-vertical"
                      :label="t(`${KEY}.queue.menu`, { name: row.original.personName })"
                      variant="ghost"
                    />
                  </UDropdownMenu>
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex items-start justify-between gap-2">
              <button
                type="button"
                class="flex min-h-16 min-w-0 flex-col gap-1 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                :aria-label="t(`${KEY}.queue.open_named`, { name: row.personName })"
                @click="open(row)"
              >
                <span class="font-medium text-highlighted">{{ row.personName }}</span>
                <span class="text-sm">{{ t(`${KEY}.groups.${row.group}.title`) }} · {{ sentOn(row) }}</span>
                <span class="text-sm text-muted">{{ t(`${KEY}.states.${row.state}`) }}</span>
                <span
                  v-if="row.waitingForYou"
                  class="text-sm text-primary"
                >{{ t(`${KEY}.queue.waiting_for_you`) }}</span>
              </button>
              <UDropdownMenu
                :items="rowActions(row)"
                :content="{ align: 'end' }"
              >
                <ImansIconButton
                  icon="i-lucide-ellipsis-vertical"
                  :label="t(`${KEY}.queue.menu`, { name: row.personName })"
                  variant="ghost"
                />
              </UDropdownMenu>
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <template #footer>
      <ImansListFooter
        v-if="queue.data && queue.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="queue.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t(`${KEY}.queue.filters_title`)"
    >
      <template #default="{ draft }">
        <UFormField :label="t(`${KEY}.queue.columns.state`)">
          <ImansMultiSelect
            v-model="draft.state"
            :items="stateItems"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.queue.columns.group`)">
          <ImansMultiSelect
            v-model="draft.group"
            :items="groupItems"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.queue.columns.sent`)">
          <ImansDateRangePicker
            v-model="draft.period"
            clearable
            :max-date="today"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
    <USlideover
      v-model:open="detailOpen"
      :title="t(`${KEY}.queue.detail`)"
    >
      <template #body>
        <ChangeRequestPanel
          v-if="selected"
          :key="selected"
          :request-id="selected"
          @decided="queue.refresh()"
        />
      </template>
    </USlideover>
  </ImansPage>
</template>
