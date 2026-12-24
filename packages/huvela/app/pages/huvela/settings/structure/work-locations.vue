<script setup lang="ts">
/**
 * Settings → Work Locations (ADR 0004): where work physically happens, remote included, with the
 * Establishment each belongs to and the time zone its dates are read in. The list grammar: search
 * by name, Establishment or city, filters for kind, Establishment and inactive ones in a slideover,
 * all in the URL. A row opens the Work Location's form; its menu also deactivates it, confirmed
 * with its name.
 */
import { HuvelaRegion, HuvelaTable, blankTableHeader, useHuvelaListState } from '../../../../kernel/screens';
import {
  WORK_LOCATION_FILTERS, WORK_LOCATION_KINDS, type WorkLocationRow, WorkLocationForm, useDeactivation, useEstablishments, useWorkLocationList,
} from '../../../../kernel/structure';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.structure.nav.work_locations' }],
  permission: 'huvela.structure.view',
});

const { t } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.structure.manage'));

const list = useHuvelaListState({ filters: WORK_LOCATION_FILTERS });
const places = useWorkLocationList(list);
const establishments = useEstablishments({ includeInactive: true });
const deactivation = useDeactivation('work-locations');
const filtersOpen = ref(false);

const formOpen = ref(false);
const editing = ref<WorkLocationRow | null>(null);

const kindItems = computed(() => WORK_LOCATION_KINDS.map(kind => ({ value: kind, label: t(`huvela.structure.work_location_kinds.${kind}`) })));
const establishmentItems = computed(() => (establishments.data ?? []).map(item => ({ value: item.id, label: item.attributes?.name ?? item.registrationFormatted })));

function openCreate() {
  editing.value = null;
  formOpen.value = true;
}

function openEdit(place: WorkLocationRow) {
  if (!canManage.value || !place.active) return;
  editing.value = place;
  formOpen.value = true;
}

const placeOf = (row: WorkLocationRow) => [row.address?.city, row.jurisdiction?.subdivision].filter(Boolean).join(' · ');
const establishmentOf = (row: WorkLocationRow) => row.establishmentName ?? t('huvela.structure.work_locations.form.no_establishment');

async function deactivate(place: WorkLocationRow) {
  if (await deactivation.run(place, place.name)) await places.refresh();
}

function rowActions(place: WorkLocationRow) {
  return [[
    { label: t('huvela.structure.list.edit'), icon: 'i-lucide-pencil', onSelect: () => openEdit(place) },
    { label: t('huvela.structure.list.deactivate'), icon: 'i-lucide-archive', color: 'error' as const, onSelect: () => void deactivate(place) },
  ]];
}

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.structure.fields.name') },
  { accessorKey: 'kind', header: t('huvela.structure.fields.kind') },
  { accessorKey: 'establishmentName', header: t('huvela.structure.fields.establishment') },
  { accessorKey: 'place', header: t('huvela.structure.fields.subdivision') },
  { accessorKey: 'effectiveTimeZone', header: t('huvela.structure.fields.time_zone') },
  { accessorKey: 'status', header: t('huvela.structure.fields.status') },
  { id: 'actions', header: blankTableHeader },
]);

const empty = computed(() => ({
  icon: 'i-lucide-map-pin',
  title: t('huvela.structure.work_locations.empty.title'),
  description: t('huvela.structure.work_locations.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-structure-work-locations"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.structure.work_locations.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template
          v-if="canManage"
          #actions
        >
          <UButton
            :label="t('huvela.structure.work_locations.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="openCreate"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="places"
      :empty="empty"
    >
      <template #default="{ data }">
        <ImansNoResults
          v-if="data.items.length === 0"
          :action-label="t('huvela.structure.list.clear_filters')"
          @clear-filters="list.clear()"
        />
        <HuvelaTable
          v-else
          :data="data.items"
          :caption="t('huvela.structure.nav.work_locations')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.structure.nav.work_locations')"
              :on-select="(_event: Event, row: { original: WorkLocationRow }) => openEdit(row.original)"
            >
              <template #name-cell="{ row }">
                <span class="font-medium text-highlighted">
                  {{ row.original.name }}
                </span>
              </template>
              <template #kind-cell="{ row }">
                {{ t(`huvela.structure.work_location_kinds.${row.original.kind}`) }}
              </template>
              <template #establishmentName-cell="{ row }">
                {{ establishmentOf(row.original) }}
              </template>
              <template #place-cell="{ row }">
                {{ placeOf(row.original) }}
              </template>
              <template #status-cell="{ row }">
                <UBadge
                  :label="row.original.active ? t('huvela.structure.list.active') : t('huvela.structure.list.inactive')"
                  :color="row.original.active ? 'success' : 'neutral'"
                  variant="subtle"
                />
              </template>
              <template #actions-cell="{ row }">
                <div
                  v-if="canManage && row.original.active"
                  class="flex justify-end"
                  @click.stop
                >
                  <UDropdownMenu
                    :items="rowActions(row.original)"
                    :content="{ align: 'end' }"
                  >
                    <ImansIconButton
                      icon="i-lucide-ellipsis-vertical"
                      :label="t('huvela.structure.list.menu', { name: row.original.name })"
                      variant="ghost"
                      :loading="deactivation.pending"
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
                :disabled="!canManage || !row.active"
                :aria-label="t('huvela.structure.list.edit_named', { name: row.name })"
                @click="openEdit(row)"
              >
                <span class="font-medium text-highlighted">{{ row.name }}</span>
                <span class="text-sm">{{ t(`huvela.structure.work_location_kinds.${row.kind}`) }} · {{ establishmentOf(row) }}</span>
                <span class="text-sm text-muted">{{ placeOf(row) }} · {{ row.active ? t('huvela.structure.list.active') : t('huvela.structure.list.inactive') }}</span>
              </button>
              <UDropdownMenu
                v-if="canManage && row.active"
                :items="rowActions(row)"
                :content="{ align: 'end' }"
              >
                <ImansIconButton
                  icon="i-lucide-ellipsis-vertical"
                  :label="t('huvela.structure.list.menu', { name: row.name })"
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
        v-if="places.data && places.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="places.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.structure.list.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.structure.fields.kind')">
          <ImansMultiSelect
            v-model="draft.kind"
            :items="kindItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.structure.fields.establishment')">
          <ImansMultiSelect
            v-model="draft.establishmentId"
            :items="establishmentItems"
            :loading="establishments.status === 'loading'"
          />
        </UFormField>
        <USwitch
          v-model="draft.includeInactive"
          :label="t('huvela.structure.list.show_inactive')"
        />
      </template>
    </ImansFilterSlideover>
    <WorkLocationForm
      v-model:open="formOpen"
      :work-location="editing"
      @saved="places.refresh()"
    />
  </ImansPage>
</template>
