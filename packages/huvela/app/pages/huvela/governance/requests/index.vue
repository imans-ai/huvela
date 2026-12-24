<script setup lang="ts">
/**
 * Governance → Data-subject requests: the requests of the Persons the viewer may see, open ones
 * first by deadline, with where each stands; registering a new one. The list grammar: search by
 * protocol or Person, filters for state (open and in progress by default), right, standing and the
 * day received in a slideover, all in the URL. A row opens the request's page; its menu also closes
 * it, through the closing form.
 *
 * The deadline column is a countdown with its date, "Overdue" once past; a closed request shows its
 * outcome there instead.
 */
import {
  CloseRequestForm, DeadlineBadge, REQUEST_DEFAULTS, REQUEST_FILTERS, REQUEST_RIGHTS, REQUEST_STANDINGS, REQUEST_STATES, RequestForm, type RequestRow, STANDING_COLORS, codeItems,
  deadlineToday, useRequests,
} from '../../../../areas/governance';
import { HuvelaRegion, HuvelaTable, useHuvelaListState } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' }, { labelKey: 'huvela.governance.nav.requests' }],
  permission: 'huvela.governance.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.requests.manage'));
const list = useHuvelaListState({ filters: REQUEST_FILTERS, defaults: REQUEST_DEFAULTS });
const requests = useRequests(list);
const formOpen = ref(false);
const filtersOpen = ref(false);
const closeOpen = ref(false);
const target = ref<RequestRow | null>(null);
const today = new Date();
const deadlineDay = deadlineToday(today);

const stateItems = computed(() => codeItems(REQUEST_STATES, code => t(`huvela.governance.request_states.${code}`)));
const rightItems = computed(() => codeItems(REQUEST_RIGHTS, code => t(`huvela.governance.rights.${code}`)));
const standingItems = computed(() => codeItems(REQUEST_STANDINGS, code => t(`huvela.governance.standings.${code}`)));

const columns = computed(() => [
  { accessorKey: 'protocol', header: t('huvela.governance.fields.protocol') },
  { accessorKey: 'personName', header: t('huvela.governance.fields.person') },
  { accessorKey: 'right', header: t('huvela.governance.fields.right') },
  { accessorKey: 'receivedOn', header: t('huvela.governance.fields.received_on') },
  { accessorKey: 'dueOn', header: t('huvela.governance.fields.due_on') },
  { id: 'actions', header: '' },
]);

const standingLabel = (row: RequestRow) => (row.standing === 'closed' && row.outcome
  ? t(`huvela.governance.outcomes.${row.outcome}`)
  : t(`huvela.governance.standings.${row.standing}`));
const personOf = (row: RequestRow) => row.personName ?? t('huvela.governance.unknown_person');
const pageOf = (row: RequestRow) => `/huvela/governance/requests/${row.id}`;

function rowActions(row: RequestRow) {
  const main = [{ label: t('huvela.governance.list.open'), icon: 'i-lucide-arrow-right', onSelect: () => void navigateTo(pageOf(row)) }];
  if (!canManage.value || row.state === 'closed') return [main];
  return [main, [{ label: t('huvela.governance.requests.close.submit'), icon: 'i-lucide-circle-check', onSelect: () => startClose(row) }]];
}

function startClose(row: RequestRow): void {
  target.value = row;
  closeOpen.value = true;
}

async function saved(request: RequestRow) {
  await navigateTo(pageOf(request));
}

const empty = computed(() => ({
  icon: 'i-lucide-inbox',
  title: t('huvela.governance.requests.empty.title'),
  description: t('huvela.governance.requests.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-governance-requests"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-inbox"
        :title="t('huvela.governance.nav.requests')"
        :description="t('huvela.governance.requests.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.governance.requests.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template
          v-if="canManage"
          #actions
        >
          <UButton
            :label="t('huvela.governance.requests.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="requests"
      :empty="empty"
    >
      <template #default="{ data }">
        <ImansNoResults
          v-if="data.items.length === 0"
          :action-label="t('huvela.governance.list.clear_filters')"
          @clear-filters="list.clear()"
        />
        <HuvelaTable
          v-else
          :data="data.items"
          :caption="t('huvela.governance.nav.requests')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.governance.nav.requests')"
              :on-select="(_event: Event, row: { original: RequestRow }) => navigateTo(pageOf(row.original))"
            >
              <template #protocol-cell="{ row }">
                <NuxtLink
                  :to="pageOf(row.original)"
                  class="font-medium text-highlighted underline-offset-4 hover:underline"
                  @click.stop
                >
                  {{ row.original.protocol }}
                </NuxtLink>
              </template>
              <template #personName-cell="{ row }">
                {{ personOf(row.original) }}
              </template>
              <template #right-cell="{ row }">
                {{ t(`huvela.governance.rights.${row.original.right}`) }}
              </template>
              <template #receivedOn-cell="{ row }">
                {{ format.date(row.original.receivedOn) }}
              </template>
              <template #dueOn-cell="{ row }">
                <DeadlineBadge
                  v-if="row.original.state !== 'closed' && row.original.dueOn"
                  :due-on="row.original.dueOn"
                  :today="deadlineDay"
                />
                <UBadge
                  v-else
                  :label="standingLabel(row.original)"
                  :color="STANDING_COLORS[row.original.standing]"
                  variant="subtle"
                />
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
                      :label="t('huvela.governance.requests.menu', { protocol: row.original.protocol })"
                      variant="ghost"
                    />
                  </UDropdownMenu>
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex items-start justify-between gap-2">
              <NuxtLink
                :to="pageOf(row)"
                class="flex min-h-16 min-w-0 flex-col gap-1"
              >
                <span class="font-medium text-highlighted">{{ personOf(row) }}</span>
                <span class="text-sm">{{ t(`huvela.governance.rights.${row.right}`) }}</span>
                <span class="text-sm text-muted">{{ t('huvela.governance.requests.protocol_line', { protocol: row.protocol }) }}</span>
                <DeadlineBadge
                  v-if="row.state !== 'closed' && row.dueOn"
                  :due-on="row.dueOn"
                  :today="deadlineDay"
                />
                <UBadge
                  v-else
                  class="self-start"
                  :label="standingLabel(row)"
                  :color="STANDING_COLORS[row.standing]"
                  variant="subtle"
                />
              </NuxtLink>
              <UDropdownMenu
                :items="rowActions(row)"
                :content="{ align: 'end' }"
              >
                <ImansIconButton
                  icon="i-lucide-ellipsis-vertical"
                  :label="t('huvela.governance.requests.menu', { protocol: row.protocol })"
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
        v-if="requests.data && requests.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="requests.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.governance.list.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.governance.fields.state')">
          <ImansMultiSelect
            v-model="draft.state"
            :items="stateItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.fields.right')">
          <ImansMultiSelect
            v-model="draft.right"
            :items="rightItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.fields.standing')">
          <ImansMultiSelect
            v-model="draft.standing"
            :items="standingItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.fields.received_on')">
          <ImansDateRangePicker
            v-model="draft.period"
            clearable
            :max-date="today"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
    <RequestForm
      v-model:open="formOpen"
      @saved="saved"
    />
    <CloseRequestForm
      v-if="target"
      v-model:open="closeOpen"
      :request="target"
      @saved="requests.refresh()"
    />
  </ImansPage>
</template>
