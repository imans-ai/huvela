<script setup lang="ts">
/**
 * Settings → DP calendar (`/huvela/settings/agenda`; ADR 0033), per Legal Entity:
 *
 * - the Responsibility Matrix: who answers for each obligation family from a date (the holders of an
 *   Access Profile there, a named Person, or an external party, whom Huvela never notifies). An empty
 *   cell is a warning on the calendar.
 * - the Organization's own items: one-off or recurring every month or year by a rule on the Legal
 *   Entity's calendar, with their own responsible if not the family's.
 *
 * The picker hides itself while there is one Legal Entity.
 */
import {
  type OrganizationItemView, OrganizationItemForm, ResponsibilityForm, type ResponsibilityRow, holderText, scheduleText, useOrganizationItems,
  useRemoveOrganizationItem, useResponsibilities,
} from '../../../kernel/agenda';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { StructurePicker, useStructureChoices } from '../../../kernel/structure';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.agenda.nav.settings' }],
  permission: 'huvela.agenda.manage',
});

const { t } = useI18n();
const format = useTimeFormat();
const today = new Date().toISOString().slice(0, 10);

const structure = useStructureChoices();
const legalEntityId = ref('');
watch(() => structure.data?.legalEntities[0]?.id, (first) => {
  if (first && !legalEntityId.value) legalEntityId.value = first;
}, { immediate: true });

const matrix = useResponsibilities(legalEntityId);
const items = useOrganizationItems(legalEntityId);
const families = computed(() => (matrix.data?.rows ?? []).map(row => ({ code: row.family, labelKey: row.labelKey })));

const matrixColumns = computed(() => [
  { accessorKey: 'family', header: t('huvela.agenda.settings.matrix.columns.family') },
  { accessorKey: 'holder', header: t('huvela.agenda.settings.matrix.columns.holder') },
  { accessorKey: 'from', header: t('huvela.agenda.settings.matrix.columns.from') },
  { id: 'actions', header: '' },
]);

const editingRow = ref<ResponsibilityRow | null>(null);
const matrixOpen = ref(false);
function editCell(row: ResponsibilityRow) {
  editingRow.value = row;
  matrixOpen.value = true;
}

const editingItem = ref<OrganizationItemView | null>(null);
const itemOpen = ref(false);
function newItem() {
  editingItem.value = null;
  itemOpen.value = true;
}
function editItem(item: OrganizationItemView) {
  editingItem.value = item;
  itemOpen.value = true;
}
const removal = useRemoveOrganizationItem();
async function removeItem(item: OrganizationItemView) {
  if (await removal.run(item)) await items.refresh();
}

const cellText = (row: ResponsibilityRow) => (row.holder ? holderText(row.holder, row.personName, t) : t('huvela.agenda.settings.matrix.empty_cell'));
const familyName = (code: string) => {
  const found = families.value.find(entry => entry.code === code);
  return found ? t(found.labelKey) : code;
};

const noStructure = computed(() => ({
  icon: 'i-lucide-building-2',
  title: t('huvela.agenda.settings.no_structure.title'),
  description: t('huvela.agenda.settings.no_structure.description'),
}));
const noItems = computed(() => ({
  icon: 'i-lucide-calendar-plus',
  title: t('huvela.agenda.settings.items.empty.title'),
  description: t('huvela.agenda.settings.items.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-agenda-settings"
    width="medium"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #leading>
          <StructurePicker
            v-model="legalEntityId"
            kind="legal_entity"
            name="legalEntityId"
            :label="t('huvela.agenda.settings.legal_entity')"
          />
        </template>
      </ImansToolbar>
    </template>
    <p class="text-muted">
      {{ t('huvela.agenda.settings.intro') }}
    </p>
    <HuvelaRegion
      :query="structure"
      :empty="noStructure"
    >
      <template #default>
        <div
          v-if="legalEntityId"
          class="flex flex-col gap-8"
        >
          <section class="flex flex-col gap-4">
            <ImansSectionHeader
              :title="t('huvela.agenda.settings.matrix.title')"
              :description="t('huvela.agenda.settings.matrix.description')"
            />
            <HuvelaRegion :query="matrix">
              <template #default="{ data }">
                <HuvelaTable
                  :data="data.rows"
                  :caption="t('huvela.agenda.settings.matrix.title')"
                >
                  <template #table>
                    <UTable
                      :data="[...data.rows]"
                      :columns="matrixColumns"
                      :caption="t('huvela.agenda.settings.matrix.title')"
                    >
                      <template #family-cell="{ row }">
                        {{ t(row.original.labelKey) }}
                      </template>
                      <template #holder-cell="{ row }">
                        <span :class="row.original.holder === null || row.original.holder.kind === 'nobody' ? 'text-warning' : ''">
                          {{ cellText(row.original) }}
                        </span>
                        <span
                          v-if="row.original.next"
                          class="block text-xs text-muted"
                        >
                          {{ t('huvela.agenda.settings.matrix.next', { who: holderText(row.original.next.holder, row.original.next.personName, t), date: format.date(row.original.next.from) }) }}
                        </span>
                      </template>
                      <template #from-cell="{ row }">
                        {{ row.original.from ? format.date(row.original.from) : '' }}
                      </template>
                      <template #actions-cell="{ row }">
                        <UButton
                          :label="t('huvela.agenda.settings.matrix.change')"
                          color="neutral"
                          variant="outline"
                          @click="editCell(row.original)"
                        />
                      </template>
                    </UTable>
                  </template>
                  <template #card="{ row }">
                    <div class="flex flex-col gap-1 py-3">
                      <span class="font-medium text-highlighted">{{ t(row.labelKey) }}</span>
                      <span
                        class="text-sm"
                        :class="row.holder === null || row.holder.kind === 'nobody' ? 'text-warning' : 'text-muted'"
                      >{{ cellText(row) }}</span>
                      <span
                        v-if="row.from"
                        class="text-sm text-muted"
                      >{{ t('huvela.agenda.settings.matrix.since', { date: format.date(row.from) }) }}</span>
                      <UButton
                        :label="t('huvela.agenda.settings.matrix.change')"
                        color="neutral"
                        variant="outline"
                        class="self-start"
                        @click="editCell(row)"
                      />
                    </div>
                  </template>
                </HuvelaTable>
              </template>
            </HuvelaRegion>
          </section>
          <section class="flex flex-col gap-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <ImansSectionHeader
                :title="t('huvela.agenda.settings.items.title')"
                :description="t('huvela.agenda.settings.items.description')"
              />
              <UButton
                :label="t('huvela.agenda.settings.items.add')"
                icon="i-lucide-plus"
                color="primary"
                @click="newItem"
              />
            </div>
            <HuvelaRegion
              :query="items"
              :empty="noItems"
            >
              <template #default="{ data }">
                <ul class="flex flex-col divide-y divide-default">
                  <li
                    v-for="item in data"
                    :key="item.id"
                    class="flex flex-wrap items-start justify-between gap-3 py-3"
                  >
                    <div class="flex min-w-0 flex-col gap-1">
                      <span class="font-medium text-highlighted">{{ item.title }}</span>
                      <span class="text-sm text-muted">
                        {{ scheduleText(item.schedule, t, format.date) }} · {{ familyName(item.family) }}
                      </span>
                      <span class="text-sm text-muted">
                        {{ item.responsible ? holderText(item.responsible, null, t) : t('huvela.agenda.settings.items.matrix_responsible') }}
                      </span>
                    </div>
                    <div class="flex flex-wrap gap-2">
                      <UButton
                        :label="t('huvela.agenda.settings.items.edit')"
                        color="neutral"
                        variant="outline"
                        @click="editItem(item)"
                      />
                      <UButton
                        :label="t('huvela.agenda.settings.items.remove.action')"
                        color="error"
                        variant="ghost"
                        :loading="removal.pending"
                        @click="removeItem(item)"
                      />
                    </div>
                  </li>
                </ul>
              </template>
            </HuvelaRegion>
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <ResponsibilityForm
      v-model:open="matrixOpen"
      :legal-entity-id="legalEntityId"
      :row="editingRow"
      :today="today"
      @saved="matrix.refresh()"
    />
    <OrganizationItemForm
      v-model:open="itemOpen"
      :legal-entity-id="legalEntityId"
      :item="editingItem"
      :families="families"
      :today="today"
      @saved="items.refresh()"
    />
  </ImansPage>
</template>
