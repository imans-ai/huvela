<script setup lang="ts">
/**
 * The Pay Structures page body (`/huvela/compensation/structures`): each structure with its
 * currency, basis, scope summary, the version in force and the next one, open drafts and who may
 * see its ranges; the create form. A structure may cover part of the workforce only.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable, blankTableHeader } from '../../../kernel/screens';
import StructureForm from './StructureForm.vue';
import type { StructureRow } from './model';
import { useStructures } from './queries';

const { t, locale } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.pay_structures.manage'));
const showRetired = ref(false);
const structures = useStructures(() => ({ includeRetired: showRetired.value }));
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));
const formOpen = ref(false);

const inForce = (row: StructureRow) => (row.current
  ? t('huvela.compensation.structures.structures.in_force_since', { date: formatDate(row.current.from), count: row.current.gradeCount }, row.current.gradeCount)
  : t('huvela.compensation.structures.structures.no_version'));
const audiences = (row: StructureRow) => row.audiences.map(audience => t(`huvela.compensation.structures.audiences.${audience}`)).join(', ');

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.compensation.structures.fields.name') },
  { accessorKey: 'currency', header: t('huvela.compensation.structures.structures.currency') },
  { id: 'version', header: t('huvela.compensation.structures.structures.version') },
  { id: 'audiences', header: t('huvela.compensation.structures.structures.audiences') },
  { id: 'open', header: blankTableHeader },
]);
</script>

<template>
  <div>
    <ImansToolbar :hidden="structures.status === 'empty' && !showRetired">
      <template #filters>
        <USwitch
          v-model="showRetired"
          :label="t('huvela.compensation.structures.structures.show_retired')"
        />
      </template>
      <template #actions>
        <UButton
          v-if="canManage"
          :label="t('huvela.compensation.structures.structures.new')"
          icon="i-lucide-plus"
          color="primary"
          @click="formOpen = true"
        />
      </template>
    </ImansToolbar>
    <ImansEmptyState
      v-if="structures.status === 'empty' && !showRetired"
      icon="i-lucide-ruler"
      :heading-level="2"
      :title="t('huvela.compensation.structures.structures.empty.title')"
      :description="t('huvela.compensation.structures.structures.empty.description')"
      :action-label="canManage ? t('huvela.compensation.structures.structures.new') : undefined"
      @action="formOpen = true"
    />
    <HuvelaRegion
      v-else
      :query="structures"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.compensation.nav.structures')"
        >
          <template #table>
            <UTable
              :data="[...data]"
              :columns="columns"
              :caption="t('huvela.compensation.nav.structures')"
            >
              <template #name-cell="{ row }">
                <div class="flex flex-col">
                  <span class="font-medium text-highlighted">{{ row.original.name }}</span>
                  <span class="text-xs text-muted">{{ t('huvela.compensation.structures.code_line', { code: row.original.code }) }}</span>
                </div>
              </template>
              <template #version-cell="{ row }">
                <div class="flex flex-col">
                  <span>{{ inForce(row.original) }}</span>
                  <span
                    v-if="row.original.nextFrom"
                    class="text-xs text-muted"
                  >
                    {{ t('huvela.compensation.structures.structures.next_from', { date: formatDate(row.original.nextFrom) }) }}
                  </span>
                </div>
              </template>
              <template #audiences-cell="{ row }">
                <span class="text-sm text-muted">{{ audiences(row.original) }}</span>
              </template>
              <template #open-cell="{ row }">
                <div class="flex justify-end">
                  <UButton
                    :to="`/huvela/compensation/structures/${row.original.id}`"
                    :label="t('huvela.compensation.structures.open')"
                    :aria-label="t('huvela.compensation.structures.open_named', { name: row.original.name })"
                    color="neutral"
                    variant="outline"
                  />
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <NuxtLink
              :to="`/huvela/compensation/structures/${row.id}`"
              class="flex min-h-16 flex-col gap-1"
            >
              <span class="font-medium text-highlighted">{{ row.name }} · {{ row.currency }}</span>
              <span class="text-sm text-muted">{{ inForce(row) }}</span>
              <span class="text-xs text-muted">{{ audiences(row) }}</span>
            </NuxtLink>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <StructureForm
      v-model:open="formOpen"
      @saved="structures.refresh()"
    />
  </div>
</template>
