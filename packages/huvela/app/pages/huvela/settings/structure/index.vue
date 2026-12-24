<script setup lang="ts">
/**
 * Settings → Legal Entities (ADR 0004): the employers of the Organization, kept apart from the org
 * chart. With none yet, the page leads to the first run. The list grammar: search by name or by tax
 * identifier with or without its mask, filters for inactive ones and country in a slideover, all in
 * the URL. A row opens the Legal Entity's form; its menu also deactivates it, confirmed with its
 * name.
 */
import { HuvelaRegion, HuvelaTable, blankTableHeader, useHuvelaListState } from '../../../../kernel/screens';
import {
  LEGAL_ENTITY_FILTERS, type LegalEntityRow, LegalEntityForm, useDeactivation, useLegalEntityList,
} from '../../../../kernel/structure';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.structure.nav.legal_entities' }],
  permission: 'huvela.structure.view',
});

const { t } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.structure.manage'));

const list = useHuvelaListState({ filters: LEGAL_ENTITY_FILTERS });
const entities = useLegalEntityList(list);
const deactivation = useDeactivation('legal-entities');
const filtersOpen = ref(false);

const formOpen = ref(false);
const editing = ref<LegalEntityRow | null>(null);

const countryItems = computed(() => (entities.data?.countries ?? []).map(country => ({ value: country, label: country })));

function openCreate() {
  editing.value = null;
  formOpen.value = true;
}

function openEdit(entity: LegalEntityRow) {
  if (!canManage.value || !entity.active) return;
  editing.value = entity;
  formOpen.value = true;
}

async function deactivate(entity: LegalEntityRow) {
  if (await deactivation.run(entity, entity.displayName)) await entities.refresh();
}

function rowActions(entity: LegalEntityRow) {
  return [[
    { label: t('huvela.structure.list.edit'), icon: 'i-lucide-pencil', onSelect: () => openEdit(entity) },
    { label: t('huvela.structure.list.deactivate'), icon: 'i-lucide-archive', color: 'error' as const, onSelect: () => void deactivate(entity) },
  ]];
}

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.structure.fields.name') },
  { accessorKey: 'country', header: t('huvela.structure.fields.country') },
  { accessorKey: 'taxId', header: t('huvela.structure.fields.tax_id') },
  { accessorKey: 'currency', header: t('huvela.structure.fields.currency') },
  { accessorKey: 'timeZone', header: t('huvela.structure.fields.time_zone') },
  { accessorKey: 'status', header: t('huvela.structure.fields.status') },
  { id: 'actions', header: blankTableHeader },
]);

const empty = computed(() => ({
  icon: 'i-lucide-landmark',
  title: t('huvela.structure.legal_entities.empty.title'),
  description: canManage.value ? t('huvela.structure.legal_entities.empty.description') : t('huvela.structure.legal_entities.empty.description_view'),
  actionLabel: canManage.value ? t('huvela.structure.legal_entities.empty.action') : undefined,
  actionTo: canManage.value ? '/huvela/settings/structure/first-run' : undefined,
}));
</script>

<template>
  <ImansPage
    id="huvela-structure-legal-entities"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.structure.legal_entities.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template
          v-if="canManage"
          #actions
        >
          <UButton
            :label="t('huvela.structure.legal_entities.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="openCreate"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="entities"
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
          :caption="t('huvela.structure.nav.legal_entities')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.structure.nav.legal_entities')"
              :on-select="(_event: Event, row: { original: LegalEntityRow }) => openEdit(row.original)"
            >
              <template #name-cell="{ row }">
                <div class="flex flex-col">
                  <span class="font-medium text-highlighted">
                    {{ row.original.displayName }}
                  </span>
                  <span
                    v-if="row.original.tradeName"
                    class="text-sm text-muted"
                  >
                    {{ row.original.legalName }}
                  </span>
                </div>
              </template>
              <template #taxId-cell="{ row }">
                <span class="tabular-nums">{{ row.original.taxIdFormatted }}</span>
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
                      :label="t('huvela.structure.list.menu', { name: row.original.displayName })"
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
                :aria-label="t('huvela.structure.list.edit_named', { name: row.displayName })"
                @click="openEdit(row)"
              >
                <span class="font-medium text-highlighted">{{ row.displayName }}</span>
                <span class="text-sm tabular-nums">{{ row.taxIdFormatted }}</span>
                <span class="text-sm text-muted">{{ row.country }} · {{ row.currency }} · {{ row.active ? t('huvela.structure.list.active') : t('huvela.structure.list.inactive') }}</span>
              </button>
              <UDropdownMenu
                v-if="canManage && row.active"
                :items="rowActions(row)"
                :content="{ align: 'end' }"
              >
                <ImansIconButton
                  icon="i-lucide-ellipsis-vertical"
                  :label="t('huvela.structure.list.menu', { name: row.displayName })"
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
        v-if="entities.data && entities.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="entities.data.total"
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
        <USwitch
          v-model="draft.includeInactive"
          :label="t('huvela.structure.list.show_inactive')"
        />
        <UFormField :label="t('huvela.structure.fields.country')">
          <ImansMultiSelect
            v-model="draft.country"
            :items="countryItems"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
    <LegalEntityForm
      v-model:open="formOpen"
      :entity="editing"
      @saved="entities.refresh()"
    />
  </ImansPage>
</template>
