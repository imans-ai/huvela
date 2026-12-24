<script setup lang="ts">
/**
 * Settings → Establishments (ADR 0004): the registered units of each Legal Entity, with the
 * attributes in force today. The list grammar: search by name, city, Legal Entity or registration
 * number with or without its mask, filters for Legal Entity and inactive ones in a slideover, all
 * in the URL. A row opens the Establishment's form; its menu also deactivates it, confirmed with
 * its name.
 */
import { HuvelaRegion, HuvelaTable, blankTableHeader, useHuvelaListState } from '../../../../kernel/screens';
import {
  ESTABLISHMENT_FILTERS, type EstablishmentRow, EstablishmentForm, useDeactivation, useEstablishmentList, useLegalEntities,
} from '../../../../kernel/structure';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.structure.nav.establishments' }],
  permission: 'huvela.structure.view',
});

const { t } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.structure.manage'));

const list = useHuvelaListState({ filters: ESTABLISHMENT_FILTERS });
const establishments = useEstablishmentList(list);
const entities = useLegalEntities(true);
const deactivation = useDeactivation('establishments');
const filtersOpen = ref(false);

const formOpen = ref(false);
const editing = ref<EstablishmentRow | null>(null);

const entityItems = computed(() => (entities.data ?? []).map(entity => ({ value: entity.id, label: entity.displayName })));

function openCreate() {
  editing.value = null;
  formOpen.value = true;
}

function openEdit(establishment: EstablishmentRow) {
  if (!canManage.value || !establishment.active) return;
  editing.value = establishment;
  formOpen.value = true;
}

const nameOf = (row: EstablishmentRow) => row.attributes?.name ?? row.registrationFormatted;
const placeOf = (row: EstablishmentRow) => [row.attributes?.address?.city, row.attributes?.subdivision].filter(Boolean).join(' · ');

async function deactivate(establishment: EstablishmentRow) {
  if (await deactivation.run(establishment, nameOf(establishment))) await establishments.refresh();
}

function rowActions(establishment: EstablishmentRow) {
  return [[
    { label: t('huvela.structure.list.edit'), icon: 'i-lucide-pencil', onSelect: () => openEdit(establishment) },
    { label: t('huvela.structure.list.deactivate'), icon: 'i-lucide-archive', color: 'error' as const, onSelect: () => void deactivate(establishment) },
  ]];
}

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.structure.fields.name') },
  { accessorKey: 'legalEntityName', header: t('huvela.structure.fields.legal_entity') },
  { accessorKey: 'registration', header: t('huvela.structure.fields.registration_number') },
  { accessorKey: 'place', header: t('huvela.structure.fields.subdivision') },
  { accessorKey: 'timeZone', header: t('huvela.structure.fields.time_zone') },
  { accessorKey: 'status', header: t('huvela.structure.fields.status') },
  { id: 'actions', header: blankTableHeader },
]);

const empty = computed(() => ({
  icon: 'i-lucide-building-2',
  title: t('huvela.structure.establishments.empty.title'),
  description: t('huvela.structure.establishments.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-structure-establishments"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.structure.establishments.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template
          v-if="canManage"
          #actions
        >
          <UButton
            :label="t('huvela.structure.establishments.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="openCreate"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="establishments"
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
          :caption="t('huvela.structure.nav.establishments')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.structure.nav.establishments')"
              :on-select="(_event: Event, row: { original: EstablishmentRow }) => openEdit(row.original)"
            >
              <template #name-cell="{ row }">
                <div class="flex flex-col">
                  <span class="font-medium text-highlighted">
                    {{ nameOf(row.original) }}
                  </span>
                  <span
                    v-if="row.original.headOffice"
                    class="text-sm text-muted"
                  >
                    {{ t('huvela.structure.fields.head_office') }}
                  </span>
                </div>
              </template>
              <template #registration-cell="{ row }">
                <span class="tabular-nums">{{ row.original.registrationFormatted }}</span>
              </template>
              <template #place-cell="{ row }">
                {{ placeOf(row.original) }}
              </template>
              <template #timeZone-cell="{ row }">
                {{ row.original.attributes?.timeZone ?? '' }}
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
                      :label="t('huvela.structure.list.menu', { name: nameOf(row.original) })"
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
                :aria-label="t('huvela.structure.list.edit_named', { name: nameOf(row) })"
                @click="openEdit(row)"
              >
                <span class="font-medium text-highlighted">{{ nameOf(row) }}</span>
                <span class="text-sm">{{ row.legalEntityName }}</span>
                <span class="text-sm tabular-nums">{{ row.registrationFormatted }}</span>
                <span class="text-sm text-muted">{{ placeOf(row) }} · {{ row.active ? t('huvela.structure.list.active') : t('huvela.structure.list.inactive') }}</span>
              </button>
              <UDropdownMenu
                v-if="canManage && row.active"
                :items="rowActions(row)"
                :content="{ align: 'end' }"
              >
                <ImansIconButton
                  icon="i-lucide-ellipsis-vertical"
                  :label="t('huvela.structure.list.menu', { name: nameOf(row) })"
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
        v-if="establishments.data && establishments.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="establishments.data.total"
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
        <UFormField :label="t('huvela.structure.fields.legal_entity')">
          <ImansMultiSelect
            v-model="draft.legalEntityId"
            :items="entityItems"
            :loading="entities.status === 'loading'"
          />
        </UFormField>
        <USwitch
          v-model="draft.includeInactive"
          :label="t('huvela.structure.list.show_inactive')"
        />
      </template>
    </ImansFilterSlideover>
    <EstablishmentForm
      v-model:open="formOpen"
      :establishment="editing"
      @saved="establishments.refresh()"
    />
  </ImansPage>
</template>
