<script setup lang="ts">
/**
 * Settings → Catalogs: every coded list the areas declared, whether a Country Pack supplies
 * official items for it, and how many items the Organization added. A row opens the kind.
 */
import { useCatalogKinds } from '../../../../kernel/catalog';
import { HuvelaRegion, blankTableHeader } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.catalog.nav.catalogs' }],
  permission: 'huvela.catalog.view',
});

const { t } = useI18n();
const kinds = useCatalogKinds();

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.catalog.list.kind') },
  { accessorKey: 'official', header: t('huvela.catalog.list.official') },
  { accessorKey: 'organizationItems', header: t('huvela.catalog.list.organization_items') },
  { id: 'actions', header: blankTableHeader },
]);

const empty = computed(() => ({
  icon: 'i-lucide-list',
  title: t('huvela.catalog.list.empty.title'),
  description: t('huvela.catalog.list.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-catalog-kinds"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-list"
        :title="t('huvela.catalog.nav.catalogs')"
        :description="t('huvela.catalog.list.intro')"
      />
    </template>
    <HuvelaRegion
      :query="kinds"
      :empty="empty"
    >
      <template #default="{ data }">
        <UTable
          :data="[...data.kinds]"
          :columns="columns"
          :caption="t('huvela.catalog.nav.catalogs')"
        >
          <template #name-cell="{ row }">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium text-highlighted">
                {{ t(row.original.labelKey) }}
              </span>
              <UBadge
                v-if="row.original.example"
                :label="t('huvela.catalog.list.example')"
                color="neutral"
                variant="outline"
              />
            </div>
          </template>
          <template #official-cell="{ row }">
            {{ row.original.official ? t('huvela.catalog.list.official_yes') : t('huvela.catalog.list.official_no') }}
          </template>
          <template #actions-cell="{ row }">
            <div class="flex justify-end">
              <UButton
                :label="t('huvela.catalog.list.open')"
                :aria-label="t('huvela.catalog.list.open_named', { name: t(row.original.labelKey) })"
                :to="`/huvela/settings/catalogs/${row.original.key}`"
                color="neutral"
                variant="outline"
              />
            </div>
          </template>
        </UTable>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
