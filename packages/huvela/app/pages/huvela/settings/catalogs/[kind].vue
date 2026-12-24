<script setup lang="ts">
/**
 * Settings → Catalogs → one kind: the official items each Country Pack in use supplies, with the
 * table version they come from (read-only: an official code is never relabelled or reused), and the
 * Organization's own items with their labels, mapping and active dates. An owner adds, relabels,
 * maps and deactivates the Organization's items; an item a pack requires to be mapped is flagged.
 */
import { CatalogItemForm, type OrganizationItem, itemLabel, useCatalogKind, useDeactivateCatalogItem } from '../../../../kernel/catalog';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' },
    { labelKey: 'huvela.catalog.nav.catalogs', to: '/huvela/settings/catalogs' },
    { labelKey: 'huvela.catalog.detail.breadcrumb', dynamic: true },
  ],
  permission: 'huvela.catalog.view',
});

const { t, locale } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.catalog.manage'));
const kind = computed(() => String(route.params.kind));
const detail = useCatalogKind(kind);
const deactivating = useDeactivateCatalogItem();
const formOpen = ref(false);
const editing = ref<OrganizationItem | null>(null);

const label = (item: OrganizationItem) => itemLabel(item, locale.value, detail.data?.defaultLocale ?? null, key => t(key));

function openCreate() {
  editing.value = null;
  formOpen.value = true;
}

function openEdit(item: OrganizationItem) {
  editing.value = item;
  formOpen.value = true;
}

async function deactivate(item: OrganizationItem) {
  if (await deactivating.run(item, label(item))) await detail.refresh();
}

const officialColumns = computed(() => [
  { accessorKey: 'code', header: t('huvela.catalog.fields.code') },
  { accessorKey: 'label', header: t('huvela.catalog.fields.label') },
]);

const itemColumns = computed(() => [
  { accessorKey: 'code', header: t('huvela.catalog.fields.code') },
  { accessorKey: 'label', header: t('huvela.catalog.fields.label') },
  { accessorKey: 'mapping', header: t('huvela.catalog.fields.mapping') },
  { accessorKey: 'dates', header: t('huvela.catalog.fields.active') },
  { id: 'actions', header: '' },
]);

const tableStatus = (status: 'found' | 'stale_dataset' | 'unsupported', version: string | null, coverageUntil: string | null) => {
  if (status === 'found') return t('huvela.catalog.detail.table_version', { version: version ?? '' });
  if (status === 'stale_dataset') return t('huvela.catalog.detail.table_stale', { date: coverageUntil ? format.date(coverageUntil) : '' });
  return t('huvela.catalog.detail.table_none');
};

const notFound = computed(() => ({
  icon: 'i-lucide-list',
  title: t('huvela.catalog.detail.not_found.title'),
  description: t('huvela.catalog.detail.not_found.description'),
  actionLabel: t('huvela.catalog.detail.back'),
  actionTo: '/huvela/settings/catalogs',
}));
</script>

<template>
  <ImansPage
    id="huvela-catalog-kind"
    width="wide"
    :title="detail.data ? t(detail.data.kind.labelKey) : undefined"
    :description="detail.data && detail.data.kind.descriptionKey ? t(detail.data.kind.descriptionKey) : undefined"
  >
    <HuvelaRegion
      :query="detail"
      :not-found="notFound"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.catalog.detail.organization_items')"
              :description="t('huvela.catalog.detail.organization_items_help')"
              :level="3"
            >
              <template #actions>
                <UButton
                  v-if="canManage"
                  :label="t('huvela.catalog.detail.add')"
                  icon="i-lucide-plus"
                  color="primary"
                  @click="openCreate"
                />
              </template>
            </ImansSectionHeader>
            <p
              v-if="data.items.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.catalog.detail.no_items') }}
            </p>
            <UTable
              v-else
              :data="[...data.items]"
              :columns="itemColumns"
              :caption="t('huvela.catalog.detail.organization_items')"
            >
              <template #label-cell="{ row }">
                <span class="font-medium text-highlighted">
                  {{ label(row.original) }}
                </span>
              </template>
              <template #mapping-cell="{ row }">
                <div class="flex flex-wrap items-center gap-2">
                  <span v-if="row.original.mapping">
                    {{ t('huvela.catalog.detail.mapped', { pack: row.original.mapping.pack, code: row.original.mapping.code, version: row.original.mapping.version }) }}
                  </span>
                  <span
                    v-else
                    class="text-muted"
                  >
                    {{ t('huvela.catalog.detail.unmapped') }}
                  </span>
                  <UBadge
                    v-for="pack in row.original.needsMapping"
                    :key="pack"
                    :label="t('huvela.catalog.detail.needs_mapping', { pack })"
                    color="warning"
                    variant="subtle"
                  />
                </div>
              </template>
              <template #dates-cell="{ row }">
                <UBadge
                  :label="row.original.active ? t('huvela.catalog.detail.active') : t('huvela.catalog.detail.inactive')"
                  :color="row.original.active ? 'success' : 'neutral'"
                  variant="subtle"
                />
                <span
                  v-if="row.original.activeUntil"
                  class="block text-sm text-muted"
                >
                  {{ t('huvela.catalog.detail.until', { date: format.date(row.original.activeUntil) }) }}
                </span>
              </template>
              <template #actions-cell="{ row }">
                <div
                  v-if="canManage"
                  class="flex justify-end gap-2"
                >
                  <UButton
                    :label="t('huvela.catalog.detail.edit')"
                    :aria-label="t('huvela.catalog.detail.edit_named', { name: label(row.original) })"
                    color="neutral"
                    variant="outline"
                    @click="openEdit(row.original)"
                  />
                  <UButton
                    v-if="row.original.active"
                    :label="t('huvela.catalog.detail.deactivate')"
                    :aria-label="t('huvela.catalog.detail.deactivate_named', { name: label(row.original) })"
                    :loading="deactivating.pending"
                    color="neutral"
                    variant="outline"
                    @click="deactivate(row.original)"
                  />
                </div>
              </template>
            </UTable>
          </UCard>
          <UCard
            v-for="table in data.tables"
            :key="table.pack"
          >
            <ImansSectionHeader
              :title="t('huvela.catalog.detail.official_items', { pack: t(table.packLabelKey) })"
              :description="tableStatus(table.status, table.version, table.coverageUntil)"
              :level="3"
            />
            <UAlert
              v-if="table.mappingRequired"
              class="mb-4"
              color="info"
              variant="subtle"
              icon="i-lucide-info"
              :title="t('huvela.catalog.detail.mapping_required')"
            />
            <UTable
              :data="[...table.items]"
              :columns="officialColumns"
              :caption="t('huvela.catalog.detail.official_items', { pack: t(table.packLabelKey) })"
            >
              <template #label-cell="{ row }">
                {{ row.original.labelKey ? t(row.original.labelKey) : row.original.code }}
              </template>
            </UTable>
          </UCard>
          <CatalogItemForm
            v-model:open="formOpen"
            :kind="data.kind.key"
            :tables="data.tables"
            :item="editing"
            @saved="detail.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
