<script setup lang="ts">
/**
 * The Positions page body (ADR 0017). While position management is off, a state that explains it
 * and points to People settings, where it is switched on. Once on, the Positions as of a date as
 * seat cards grouped under their unit (number, title, Job, capacity, a fill bar of the holders'
 * full-time equivalents against the capacity, the state as a label and an outline pattern, the
 * handover overlap date), or the same facts as a table; a search, a state and an occupancy filter,
 * and the create form. A card opens the Position's detail in a slideover. The date, the view and
 * the selected Position live in the address (`?on=`, `?view=`, `?position=`).
 *
 * "Filled" comes from the server, derived from Assignments; the page never names a holder and
 * counts nothing over Positions.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import PositionDetail from './PositionDetail.vue';
import PositionForm from './PositionForm.vue';
import { type Occupancy, type PositionDetail as PositionDetailView, type PositionRow, type PositionState, POSITION_STATES, fillPercent, groupByUnit, occupancyColor, stateColor, stateOutline } from './model';
import { usePositions } from './queries';

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.org.manage'));
const canConfigure = computed(() => session.can('huvela.people.configure'));

const queryText = (key: string) => (typeof route.query[key] === 'string' ? route.query[key] as string : '');
const on = computed({
  get: () => queryText('on'),
  set: (value: string) => void router.replace({ query: { ...route.query, on: value || undefined } }),
});
const view = computed<'cards' | 'table'>({
  get: () => (queryText('view') === 'table' ? 'table' : 'cards'),
  set: (value: 'cards' | 'table') => void router.replace({ query: { ...route.query, view: value === 'table' ? 'table' : undefined } }),
});
const selected = computed<string | null>({
  get: () => queryText('position') || null,
  set: (value: string | null) => void router.replace({ query: { ...route.query, position: value ?? undefined } }),
});
const detailOpen = computed({
  get: () => selected.value !== null,
  set: (value: boolean) => {
    if (!value) selected.value = null;
  },
});

type StateFilter = 'current' | PositionState;
const search = ref('');
const state = ref<StateFilter>('current');
const occupancy = ref<Occupancy | 'all'>('all');
const positions = usePositions(() => ({
  on: on.value,
  occupancy: occupancy.value === 'all' ? '' : occupancy.value,
  includeClosed: state.value === 'closed',
}));
const enabled = computed(() => positions.data?.enabled ?? true);
const readOn = computed(() => on.value || positions.data?.on || new Date().toISOString().slice(0, 10));
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const shown = computed(() => {
  const query = fold(search.value.trim());
  return (positions.data?.positions ?? [])
    .filter(item => state.value === 'current' || item.state === state.value)
    .filter(item => query === '' || fold(`${item.number} ${item.title} ${item.unitName ?? ''} ${item.jobTitle ?? ''}`).includes(query));
});
const groups = computed(() => groupByUnit(shown.value));
const narrowed = computed(() => state.value !== 'current' || occupancy.value !== 'all');

const states = computed(() => [
  { value: 'current' as const, label: t('huvela.org.positions.filters.current') },
  ...POSITION_STATES.map(item => ({ value: item, label: t(`huvela.org.positions.states.${item}`) })),
]);
const occupancies = computed(() => [
  { value: 'all' as const, label: t('huvela.org.positions.filters.all') },
  { value: 'vacant' as const, label: t('huvela.org.positions.occupancy.vacant') },
  { value: 'partly_filled' as const, label: t('huvela.org.positions.occupancy.partly_filled') },
  { value: 'filled' as const, label: t('huvela.org.positions.occupancy.filled') },
]);
const views = computed(() => [
  { value: 'cards', label: t('huvela.org.positions.views.cards'), icon: 'i-lucide-layout-grid' },
  { value: 'table', label: t('huvela.org.positions.views.table'), icon: 'i-lucide-table' },
]);
const viewModel = computed({
  get: () => view.value as string,
  set: (value: string) => {
    view.value = value === 'table' ? 'table' : 'cards';
  },
});

const numberFormat = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 4 }));
const formatFte = (fte: string) => numberFormat.value.format(Number(fte));
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));
const fillLabel = (item: PositionRow) => t('huvela.org.positions.capacity_use', { used: formatFte(item.used), capacity: formatFte(item.capacity) });

const columns = computed(() => [
  { accessorKey: 'number', header: t('huvela.org.positions.fields.number') },
  { accessorKey: 'title', header: t('huvela.org.positions.fields.title') },
  { accessorKey: 'unitName', header: t('huvela.org.positions.fields.unit') },
  { accessorKey: 'jobTitle', header: t('huvela.org.positions.fields.job') },
  { accessorKey: 'capacity', header: t('huvela.org.positions.fields.capacity') },
  { accessorKey: 'occupancy', header: t('huvela.org.positions.fields.filled') },
  { accessorKey: 'state', header: t('huvela.org.positions.fields.state') },
]);

function clearFilters() {
  search.value = '';
  state.value = 'current';
  occupancy.value = 'all';
}

const createOpen = ref(false);
async function created(position: PositionDetailView) {
  await positions.refresh();
  selected.value = position.id;
}
</script>

<template>
  <div>
    <ImansEmptyState
      v-if="!enabled"
      icon="i-lucide-layout-grid"
      :heading-level="2"
      :title="t('huvela.org.positions.off.title')"
      :description="canConfigure ? t('huvela.org.positions.off.description_configure') : t('huvela.org.positions.off.description')"
      :action-label="canConfigure ? t('huvela.org.positions.off.action') : undefined"
      action-to="/huvela/settings/people"
    />
    <template v-else>
      <ImansToolbar
        v-model:search="search"
        :search-placeholder="t('huvela.org.positions.search')"
        :hidden="positions.status === 'empty' && !narrowed"
      >
        <template #filters>
          <div class="flex flex-wrap items-center gap-3">
            <label
              for="org-positions-on"
              class="text-sm text-muted"
            >
              {{ t('huvela.org.positions.as_of') }}
            </label>
            <UInput
              id="org-positions-on"
              :model-value="readOn"
              type="date"
              @update:model-value="on = String($event)"
            />
            <USelect
              v-model="state"
              :items="states"
              value-key="value"
              :aria-label="t('huvela.org.positions.filters.state')"
            />
            <USelect
              v-model="occupancy"
              :items="occupancies"
              value-key="value"
              :aria-label="t('huvela.org.positions.filters.occupancy')"
            />
            <UTabs
              v-model="viewModel"
              :items="views"
              :content="false"
              :aria-label="t('huvela.org.positions.views.label')"
            />
          </div>
        </template>
        <template #actions>
          <UButton
            v-if="canManage"
            :label="t('huvela.org.positions.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="createOpen = true"
          />
        </template>
      </ImansToolbar>

      <ImansEmptyState
        v-if="positions.status === 'empty' && !narrowed"
        icon="i-lucide-layout-grid"
        :heading-level="2"
        :title="t('huvela.org.positions.empty.title')"
        :description="canManage ? t('huvela.org.positions.empty.description_manage') : t('huvela.org.positions.empty.description')"
        :action-label="canManage ? t('huvela.org.positions.empty.action') : undefined"
        @action="createOpen = true"
      />
      <HuvelaRegion
        v-else
        :query="positions"
        :empty="{ icon: 'i-lucide-layout-grid', title: t('huvela.org.positions.empty.title'), description: t('huvela.org.positions.empty.description') }"
      >
        <template #default>
          <ImansNoResults
            v-if="shown.length === 0"
            @clear-filters="clearFilters"
          />
          <div
            v-else-if="view === 'cards'"
            class="flex flex-col gap-6"
          >
            <section
              v-for="group in groups"
              :key="group.unitId"
              :aria-label="group.unitName ?? t('huvela.org.positions.unknown')"
            >
              <ImansSectionHeader
                :title="group.unitName ?? t('huvela.org.positions.unknown')"
                :description="t('huvela.org.positions.seats_count', { count: group.positions.length }, group.positions.length)"
                :level="3"
              />
              <ul class="grid grid-cols-1 gap-3 @xl:grid-cols-2 @5xl:grid-cols-3">
                <li
                  v-for="item in group.positions"
                  :key="item.id"
                >
                  <button
                    type="button"
                    class="flex min-h-16 w-full flex-col gap-2 rounded-md border-2 bg-default p-3 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    :class="[stateOutline(item.state), selected === item.id ? 'border-primary' : 'border-accented']"
                    :aria-current="selected === item.id ? 'true' : undefined"
                    @click="selected = item.id"
                  >
                    <span class="flex items-start justify-between gap-2">
                      <span class="flex min-w-0 flex-col">
                        <span class="truncate font-medium text-highlighted">{{ item.title }}</span>
                        <span class="truncate text-xs text-muted">{{ [t('huvela.org.positions.number_line', { number: item.number }), item.jobTitle].filter(Boolean).join(' · ') }}</span>
                      </span>
                      <UBadge
                        :label="t(`huvela.org.positions.states.${item.state}`)"
                        :color="stateColor(item.state)"
                        variant="outline"
                      />
                    </span>
                    <UProgress
                      :model-value="fillPercent(item)"
                      :aria-label="fillLabel(item)"
                    />
                    <span class="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span class="text-muted">{{ fillLabel(item) }}</span>
                      <span class="flex flex-wrap gap-1">
                        <UBadge
                          :label="t(`huvela.org.positions.occupancy.${item.occupancy}`)"
                          :color="occupancyColor(item.occupancy)"
                          variant="subtle"
                        />
                        <UBadge
                          v-if="item.overlapUntil"
                          icon="i-lucide-arrow-right-left"
                          :label="t('huvela.org.positions.overlap_chip', { date: formatDate(item.overlapUntil) })"
                          color="neutral"
                          variant="subtle"
                        />
                      </span>
                    </span>
                  </button>
                </li>
              </ul>
            </section>
          </div>
          <HuvelaTable
            v-else
            :data="shown"
            :caption="t('huvela.org.positions.list_label')"
          >
            <template #table>
              <UTable
                :data="[...shown]"
                :columns="columns"
                :caption="t('huvela.org.positions.list_label')"
              >
                <template #number-cell="{ row }">
                  <UButton
                    color="neutral"
                    variant="link"
                    :label="row.original.number"
                    @click="selected = row.original.id"
                  />
                </template>
                <template #unitName-cell="{ row }">
                  {{ row.original.unitName ?? '—' }}
                </template>
                <template #jobTitle-cell="{ row }">
                  {{ row.original.jobTitle ?? '—' }}
                </template>
                <template #capacity-cell="{ row }">
                  {{ fillLabel(row.original) }}
                </template>
                <template #occupancy-cell="{ row }">
                  {{ t(`huvela.org.positions.occupancy.${row.original.occupancy}`) }}
                </template>
                <template #state-cell="{ row }">
                  {{ t(`huvela.org.positions.states.${row.original.state}`) }}
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex min-h-16 flex-col gap-1">
                <UButton
                  class="self-start"
                  color="neutral"
                  variant="link"
                  :label="row.title"
                  @click="selected = row.id"
                />
                <span class="text-sm text-muted">{{ [t('huvela.org.positions.number_line', { number: row.number }), row.unitName, row.jobTitle].filter(Boolean).join(' · ') }}</span>
                <span class="text-sm text-muted">{{ fillLabel(row) }} · {{ t(`huvela.org.positions.occupancy.${row.occupancy}`) }} · {{ t(`huvela.org.positions.states.${row.state}`) }}</span>
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
      <USlideover
        v-model:open="detailOpen"
        :title="t('huvela.org.positions.detail_label')"
      >
        <template #body>
          <PositionDetail
            v-if="selected"
            :key="selected"
            :position-id="selected"
            :on="readOn"
            :can-manage="canManage"
            @changed="positions.refresh()"
          />
        </template>
      </USlideover>
      <PositionForm
        v-model:open="createOpen"
        :on="readOn"
        @saved="created"
      />
    </template>
  </div>
</template>
