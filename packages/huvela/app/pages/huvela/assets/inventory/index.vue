<script setup lang="ts">
/**
 * Inventory (`/huvela/assets/inventory`): the individually tracked Assets with their state and who
 * holds them (as the viewer may see it), filtered by type, state or text; a Custodian adds an
 * Asset.
 */
import { computed, ref } from 'vue';
import { ASSET_STATES, AssetForm, type AssetRow, useAssetTypes, useInventory } from '../../../../areas/assets';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.assets.nav.inventory' }],
  permission: 'huvela.assets.view',
});

const { t } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.assets.manage'));
const search = ref('');
const state = ref('all');
const typeId = ref('all');
const filters = computed(() => ({
  search: search.value.trim() || undefined,
  state: state.value === 'all' ? undefined : state.value,
  assetTypeId: typeId.value === 'all' ? undefined : typeId.value,
}));
const rows = useInventory(filters);
const types = useAssetTypes();
const formOpen = ref(false);

const stateItems = computed(() => [{ value: 'all', label: t('huvela.assets.equipment.inventory.all_states') }, ...ASSET_STATES.map(value => ({ value, label: t(`huvela.assets.equipment.asset_states.${value}`) }))]);
const typeItems = computed(() => [{ value: 'all', label: t('huvela.assets.equipment.inventory.all_types') }, ...(types.data ?? []).filter(type => type.tracking === 'individual').map(type => ({ value: type.id, label: type.name }))]);
const columns = computed(() => [
  { accessorKey: 'tag', header: t('huvela.assets.equipment.fields.tag') },
  { accessorKey: 'assetTypeName', header: t('huvela.assets.equipment.fields.asset_type') },
  { accessorKey: 'model', header: t('huvela.assets.equipment.fields.model') },
  { accessorKey: 'state', header: t('huvela.assets.equipment.fields.state') },
  { accessorKey: 'holder', header: t('huvela.assets.equipment.fields.holder') },
]);
const holderText = (row: AssetRow) => {
  if (!row.holder) return '—';
  if (row.holder.kind === 'hidden') return t('huvela.assets.equipment.inventory.holder_hidden');
  if (row.holder.kind === 'work_location') return t('huvela.assets.equipment.inventory.held_by_place');
  return row.holder.card?.name ?? '—';
};
</script>

<template>
  <ImansPage
    id="huvela-assets-inventory"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-boxes"
        :title="t('huvela.assets.nav.inventory')"
        :description="t('huvela.assets.equipment.inventory.description')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <UInput
          v-model="search"
          icon="i-lucide-search"
          :placeholder="t('huvela.assets.equipment.inventory.search')"
          :aria-label="t('huvela.assets.equipment.inventory.search')"
        />
        <USelect
          v-model="typeId"
          :items="typeItems"
          :aria-label="t('huvela.assets.equipment.fields.asset_type')"
        />
        <USelect
          v-model="state"
          :items="stateItems"
          :aria-label="t('huvela.assets.equipment.fields.state')"
        />
        <template #actions>
          <UButton
            v-if="canManage"
            :label="t('huvela.assets.equipment.inventory.add')"
            icon="i-lucide-plus"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="rows"
      :empty="{ icon: 'i-lucide-boxes', title: t('huvela.assets.equipment.inventory.empty_title'), description: t('huvela.assets.equipment.inventory.empty_description') }"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.assets.nav.inventory')"
        >
          <template #table>
            <UTable
              :data="[...data]"
              :columns="columns"
              :caption="t('huvela.assets.nav.inventory')"
            >
              <template #tag-cell="{ row }">
                <NuxtLink
                  :to="`/huvela/assets/inventory/${row.original.id}`"
                  class="font-medium text-primary"
                >
                  {{ row.original.tag }}
                </NuxtLink>
              </template>
              <template #state-cell="{ row }">
                {{ t(`huvela.assets.equipment.asset_states.${row.original.state}`) }}
              </template>
              <template #holder-cell="{ row }">
                {{ holderText(row.original) }}
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <NuxtLink
              :to="`/huvela/assets/inventory/${row.id}`"
              class="flex min-h-16 flex-col gap-1 py-3"
            >
              <span class="font-medium text-highlighted">{{ row.assetTypeName }} · {{ row.tag }}</span>
              <span class="text-sm text-muted">{{ t(`huvela.assets.equipment.asset_states.${row.state}`) }} · {{ holderText(row) }}</span>
            </NuxtLink>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <AssetForm
      v-model:open="formOpen"
      @saved="rows.refresh()"
    />
  </ImansPage>
</template>
