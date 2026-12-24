<script setup lang="ts">
/**
 * Settings → Approval cases (ADR 0007): every case of the Organization, newest first. "Blocked"
 * lists the open cases whose stage resolved to nobody: they wait for a manager of approvals to hand
 * the stage to someone from the case's page. A stage never approves itself.
 *
 * Above the list, a bar of the cases by segment (open, blocked, overdue, closed this month):
 * choosing a segment, on the bar or from its legend by keyboard, filters the list below; choosing
 * it again goes back to the cases waiting for a decision. The list grammar: search by the
 * requester, filters for state or segment, Request Type and the day opened in a slideover, all in
 * the URL. A row opens the case's page, where it is decided, reassigned or withdrawn. The legend
 * prints every count and wraps on a phone; the list becomes one block per case there.
 */
import {
  CASE_FILTERS, CASE_LIST_DEFAULTS, CASE_LIST_FILTERS, CASE_SEGMENTS, type CaseRow, SEGMENT_LOOK, useCaseCounts, useCases, useRoutes,
} from '../../../../kernel/approvals';
import { HuvelaRegion, HuvelaTable, blankTableHeader, useHuvelaListState } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { type Segment, SegmentedBar } from '../../../../kernel/visual';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.approvals.nav.cases' }],
  permission: 'huvela.approvals.manage',
});

const { t } = useI18n();
const format = useTimeFormat();
const list = useHuvelaListState({ filters: CASE_LIST_FILTERS, defaults: CASE_LIST_DEFAULTS });
const cases = useCases(list);
const counts = useCaseCounts();
const routes = useRoutes();
const filtersOpen = ref(false);
const today = new Date();
const stateItems = computed(() => CASE_FILTERS.map(item => ({ value: item, label: t(`huvela.approvals.cases.filters.${item}`) })));
const typeItems = computed(() => (routes.data ?? []).map(type => ({ value: type.key, label: t(type.labelKey) })));
const STATE_COLORS = { pending: 'info', returned: 'warning', approved: 'success', rejected: 'error', withdrawn: 'neutral', expired: 'neutral', cancelled: 'neutral' } as const;

const segments = computed<Segment[]>(() => CASE_SEGMENTS.map(segment => ({
  key: segment,
  label: t(`huvela.approvals.cases.segments.${segment}`),
  count: counts.data?.[segment] ?? 0,
  ...SEGMENT_LOOK[segment],
})));

/** The bar's choice is the list's state filter when that filter is one segment alone. */
const activeSegment = computed<string | null>({
  get: () => {
    const [only, ...rest] = list.filters.value.state;
    return rest.length === 0 && only !== undefined && CASE_SEGMENTS.some(segment => segment === only) ? only : null;
  },
  set: (value) => {
    const segment = CASE_SEGMENTS.find(item => item === value);
    list.filters.value = { ...list.filters.value, state: segment ? [segment] : [...list.defaults.state] };
  },
});

const columns = computed(() => [
  { accessorKey: 'request', header: t('huvela.approvals.cases.fields.request') },
  { accessorKey: 'requester', header: t('huvela.approvals.cases.fields.requester') },
  { accessorKey: 'opened', header: t('huvela.approvals.cases.fields.opened') },
  { accessorKey: 'state', header: t('huvela.approvals.cases.fields.state') },
  { id: 'actions', header: blankTableHeader },
]);

const empty = computed(() => ({
  icon: 'i-lucide-list-checks',
  title: t('huvela.approvals.cases.empty.title'),
  description: t('huvela.approvals.cases.empty.description'),
}));

const pathOf = (row: CaseRow) => `/huvela/approvals/${row.id}`;
const stageOf = (row: CaseRow) => (row.stageKey ? t('huvela.approvals.cases.at_stage', { stage: row.stageKey }) : '');

function open(row: CaseRow): void {
  void navigateTo(pathOf(row));
}

function rowActions(row: CaseRow) {
  return [[{ label: t('huvela.approvals.cases.open'), icon: 'i-lucide-arrow-right', to: pathOf(row) }]];
}
</script>

<template>
  <ImansPage
    id="huvela-approval-cases"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.approvals.cases.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      />
    </template>
    <div class="flex flex-col gap-6">
      <section :aria-label="t('huvela.approvals.cases.segments.label')">
        <HuvelaRegion
          :query="counts"
          :skeleton-rows="1"
        >
          <template #default>
            <SegmentedBar
              v-model:active="activeSegment"
              :segments="segments"
              :label="t('huvela.approvals.cases.segments.label')"
            />
          </template>
        </HuvelaRegion>
      </section>
      <HuvelaRegion
        :query="cases"
        :empty="empty"
      >
        <template #default="{ data }">
          <ImansNoResults
            v-if="data.items.length === 0"
            :action-label="t('huvela.approvals.cases.clear_filters')"
            @clear-filters="list.clear()"
          />
          <HuvelaTable
            v-else
            :data="data.items"
            :caption="t('huvela.approvals.nav.cases')"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="columns"
                :caption="t('huvela.approvals.nav.cases')"
                :on-select="(_event: Event, row: { original: CaseRow }) => open(row.original)"
              >
                <template #request-cell="{ row }">
                  <div class="flex flex-col">
                    <NuxtLink
                      :to="pathOf(row.original)"
                      class="self-start rounded-md font-medium text-highlighted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      :aria-label="t('huvela.approvals.cases.open_named', { request: t(row.original.requestLabelKey) })"
                      @click.stop
                    >
                      {{ t(row.original.requestLabelKey) }}
                    </NuxtLink>
                    <span class="text-sm text-muted">{{ stageOf(row.original) }}</span>
                  </div>
                </template>
                <template #requester-cell="{ row }">
                  {{ row.original.requesterName ?? '—' }}
                </template>
                <template #opened-cell="{ row }">
                  {{ format.instant(row.original.openedAt) }}
                </template>
                <template #state-cell="{ row }">
                  <div class="flex flex-wrap gap-2">
                    <UBadge
                      :label="t(`huvela.approvals.states.${row.original.state}`)"
                      :color="STATE_COLORS[row.original.state]"
                      variant="subtle"
                    />
                    <UBadge
                      v-if="row.original.blocked"
                      :label="t('huvela.approvals.cases.blocked')"
                      color="warning"
                      variant="subtle"
                    />
                  </div>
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
                        :label="t('huvela.approvals.cases.menu', { request: t(row.original.requestLabelKey) })"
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
                  :to="pathOf(row)"
                  class="flex min-h-16 min-w-0 flex-col gap-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  :aria-label="t('huvela.approvals.cases.open_named', { request: t(row.requestLabelKey) })"
                >
                  <span class="font-medium text-highlighted">{{ t(row.requestLabelKey) }}</span>
                  <span
                    v-if="row.stageKey"
                    class="text-sm text-muted"
                  >{{ stageOf(row) }}</span>
                  <span class="text-sm text-muted">{{ row.requesterName ?? '—' }} · {{ format.instant(row.openedAt) }}</span>
                  <span class="flex flex-wrap gap-2">
                    <UBadge
                      :label="t(`huvela.approvals.states.${row.state}`)"
                      :color="STATE_COLORS[row.state]"
                      variant="subtle"
                    />
                    <UBadge
                      v-if="row.blocked"
                      :label="t('huvela.approvals.cases.blocked')"
                      color="warning"
                      variant="subtle"
                    />
                  </span>
                </NuxtLink>
                <UDropdownMenu
                  :items="rowActions(row)"
                  :content="{ align: 'end' }"
                >
                  <ImansIconButton
                    icon="i-lucide-ellipsis-vertical"
                    :label="t('huvela.approvals.cases.menu', { request: t(row.requestLabelKey) })"
                    variant="ghost"
                  />
                </UDropdownMenu>
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </div>
    <template #footer>
      <ImansListFooter
        v-if="cases.data && cases.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="cases.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.approvals.cases.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.approvals.cases.fields.state')">
          <ImansMultiSelect
            v-model="draft.state"
            :items="stateItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.approvals.cases.fields.request')">
          <ImansMultiSelect
            v-model="draft.requestType"
            :items="typeItems"
            :loading="routes.status === 'loading'"
          />
        </UFormField>
        <UFormField :label="t('huvela.approvals.cases.fields.opened')">
          <ImansDateRangePicker
            v-model="draft.period"
            clearable
            :max-date="today"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
  </ImansPage>
</template>
