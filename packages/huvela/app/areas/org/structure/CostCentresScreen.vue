<script setup lang="ts">
/**
 * The Cost Centres page body: a table on a wide screen and a list of rows on a phone, each centre
 * with its code, name, parent, Legal Entity restriction and active dates; search, a switch for the
 * inactive ones, and the create and edit form.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import CostCentreForm from './CostCentreForm.vue';
import type { CostCentreRow } from './model';
import { useCostCentres } from './queries';

const { t, locale } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.org.manage'));

const search = ref('');
const showInactive = ref(false);
const centres = useCostCentres(() => ({ includeInactive: showInactive.value }));
const all = useCostCentres({ includeInactive: true });
const today = new Date().toISOString().slice(0, 10);
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const shown = computed(() => {
  const query = fold(search.value.trim());
  return [...(centres.data ?? [])].filter(centre => query === '' || fold(`${centre.code} ${centre.name}`).includes(query));
});
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));
const period = (centre: CostCentreRow) => (centre.activeUntil
  ? t('huvela.org.structure.cost_centres.period_until', { from: formatDate(centre.activeFrom), until: formatDate(centre.activeUntil) })
  : t('huvela.org.structure.cost_centres.period_from', { from: formatDate(centre.activeFrom) }));

const formOpen = ref(false);
const editing = ref<CostCentreRow | null>(null);

function openCreate() {
  editing.value = null;
  formOpen.value = true;
}

function openEdit(centre: CostCentreRow) {
  editing.value = centre;
  formOpen.value = true;
}

async function saved() {
  await Promise.all([centres.refresh(), all.refresh()]);
}

const columns = computed(() => [
  { accessorKey: 'code', header: t('huvela.org.structure.cost_centres.fields.code') },
  { accessorKey: 'name', header: t('huvela.org.structure.cost_centres.fields.name') },
  { accessorKey: 'parentCode', header: t('huvela.org.structure.cost_centres.fields.parent') },
  { accessorKey: 'legalEntityName', header: t('huvela.org.structure.fields.legal_entity_restriction') },
  { id: 'period', header: t('huvela.org.structure.cost_centres.fields.period') },
  { id: 'status', header: t('huvela.org.structure.fields.status') },
  { id: 'actions', header: '' },
]);
</script>

<template>
  <div>
    <ImansToolbar
      v-model:search="search"
      :search-placeholder="t('huvela.org.structure.cost_centres.search')"
      :hidden="centres.status === 'empty' && !showInactive"
    >
      <template #filters>
        <USwitch
          v-model="showInactive"
          :label="t('huvela.org.structure.show_inactive')"
        />
      </template>
      <template #actions>
        <UButton
          v-if="canManage"
          :label="t('huvela.org.structure.cost_centres.new')"
          icon="i-lucide-plus"
          color="primary"
          @click="openCreate"
        />
      </template>
    </ImansToolbar>

    <ImansEmptyState
      v-if="centres.status === 'empty' && !showInactive"
      icon="i-lucide-receipt"
      :heading-level="2"
      :title="t('huvela.org.structure.cost_centres.empty.title')"
      :description="canManage ? t('huvela.org.structure.cost_centres.empty.description_manage') : t('huvela.org.structure.cost_centres.empty.description')"
      :action-label="canManage ? t('huvela.org.structure.cost_centres.empty.action') : undefined"
      @action="openCreate"
    />
    <HuvelaRegion
      v-else
      :query="centres"
      :empty="{ icon: 'i-lucide-receipt', title: t('huvela.org.structure.cost_centres.empty.title'), description: t('huvela.org.structure.cost_centres.empty.description') }"
    >
      <template #default>
        <ImansNoResults
          v-if="shown.length === 0"
          @clear-filters="search = ''"
        />
        <template v-else>
          <ul class="flex flex-col divide-y divide-default rounded-md border border-default @3xl:hidden">
            <li
              v-for="centre in shown"
              :key="centre.id"
              class="flex min-h-16 items-center gap-3 p-3"
            >
              <div class="flex min-w-0 flex-1 flex-col">
                <span class="truncate font-medium text-highlighted">
                  {{ centre.code }} · {{ centre.name }}
                </span>
                <span class="truncate text-sm text-muted">
                  {{ [centre.legalEntityName ?? t('huvela.org.structure.fields.any_legal_entity'), period(centre)].join(' · ') }}
                </span>
              </div>
              <UBadge
                v-if="!centre.active"
                :label="t('huvela.org.structure.inactive')"
                color="neutral"
                variant="subtle"
              />
              <UButton
                v-if="canManage"
                :label="t('huvela.org.structure.edit')"
                :aria-label="t('huvela.org.structure.edit_named', { name: centre.name })"
                color="neutral"
                variant="outline"
                @click="openEdit(centre)"
              />
            </li>
          </ul>
          <UTable
            class="hidden @3xl:block"
            :data="shown"
            :columns="columns"
            :caption="t('huvela.org.nav.cost_centres')"
          >
            <template #code-cell="{ row }">
              <span class="font-medium text-highlighted tabular-nums">
                {{ row.original.code }}
              </span>
            </template>
            <template #parentCode-cell="{ row }">
              {{ row.original.parentCode ?? '' }}
            </template>
            <template #legalEntityName-cell="{ row }">
              {{ row.original.legalEntityName ?? t('huvela.org.structure.fields.any_legal_entity') }}
            </template>
            <template #period-cell="{ row }">
              {{ period(row.original) }}
            </template>
            <template #status-cell="{ row }">
              <UBadge
                :label="row.original.active ? t('huvela.org.structure.active') : t('huvela.org.structure.inactive')"
                :color="row.original.active ? 'success' : 'neutral'"
                variant="subtle"
              />
            </template>
            <template #actions-cell="{ row }">
              <div
                v-if="canManage"
                class="flex justify-end"
              >
                <UButton
                  :label="t('huvela.org.structure.edit')"
                  :aria-label="t('huvela.org.structure.edit_named', { name: row.original.name })"
                  color="neutral"
                  variant="outline"
                  @click="openEdit(row.original)"
                />
              </div>
            </template>
          </UTable>
        </template>
      </template>
    </HuvelaRegion>
    <CostCentreForm
      v-model:open="formOpen"
      :centre="editing"
      :centres="all.data ?? []"
      :today="today"
      @saved="saved"
    />
  </div>
</template>
