<script setup lang="ts">
/**
 * The Job Families page body: the job architecture matrix (`JobMatrix`, families by levels with the
 * Jobs in their cells), then its twin, the list of family groups and their families, each with its
 * code, the Jobs that use it today and its active dates; the create and edit form, and the ladder
 * generator for a family. Families are optional: with none, the Job catalogue works as before and
 * the page shows only the empty state.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import JobFamilyForm from './JobFamilyForm.vue';
import JobMatrix from './JobMatrix.vue';
import LadderForm from './LadderForm.vue';
import type { JobFamilyRow } from './model';
import { useJobFamilies, useJobLevels } from './queries';

const { t } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.org.manage'));

const showInactive = ref(false);
const families = useJobFamilies(() => ({ includeInactive: showInactive.value }));
const all = useJobFamilies({ includeInactive: true });
const levels = useJobLevels();
const today = new Date().toISOString().slice(0, 10);

/** Groups first, each followed by its families; families without a group after. */
const ordered = computed(() => {
  const rows = [...(families.data ?? [])];
  const groups = rows.filter(row => row.parentId === null && row.isGroup);
  const out: JobFamilyRow[] = [];
  for (const group of groups) out.push(group, ...rows.filter(row => row.parentId === group.id));
  out.push(...rows.filter(row => row.parentId === null && !row.isGroup));
  return out;
});

const formOpen = ref(false);
const ladderOpen = ref(false);
const editing = ref<JobFamilyRow | null>(null);

function openCreate() {
  editing.value = null;
  formOpen.value = true;
}

function openEdit(family: JobFamilyRow) {
  editing.value = family;
  formOpen.value = true;
}

function openLadder(family: JobFamilyRow) {
  editing.value = family;
  ladderOpen.value = true;
}

const matrixView = ref<InstanceType<typeof JobMatrix> | null>(null);

async function listChanged() {
  await Promise.all([families.refresh(), all.refresh()]);
}

async function saved() {
  await Promise.all([listChanged(), matrixView.value?.refresh()]);
}

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.org.structure.architecture.name') },
  { accessorKey: 'code', header: t('huvela.org.structure.architecture.code') },
  { accessorKey: 'jobCount', header: t('huvela.org.structure.architecture.jobs') },
  { id: 'status', header: t('huvela.org.structure.fields.status') },
  { id: 'actions', header: '' },
]);
</script>

<template>
  <div class="flex flex-col gap-8">
    <JobMatrix
      v-if="all.status === 'ready'"
      ref="matrixView"
      :can-manage="canManage"
      @changed="listChanged"
    />
    <div class="flex flex-col gap-3">
      <h2
        v-if="all.status === 'ready'"
        class="font-heading text-lg font-medium text-highlighted"
      >
        {{ t('huvela.org.structure.architecture.matrix.list_title') }}
      </h2>
      <ImansToolbar :hidden="families.status === 'empty' && !showInactive">
        <template #filters>
          <USwitch
            v-model="showInactive"
            :label="t('huvela.org.structure.show_inactive')"
          />
        </template>
        <template #actions>
          <UButton
            v-if="canManage"
            :label="t('huvela.org.structure.architecture.families.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="openCreate"
          />
        </template>
      </ImansToolbar>
      <ImansEmptyState
        v-if="families.status === 'empty' && !showInactive"
        icon="i-lucide-folders"
        :heading-level="2"
        :title="t('huvela.org.structure.architecture.families.empty.title')"
        :description="t('huvela.org.structure.architecture.families.empty.description')"
        :action-label="canManage ? t('huvela.org.structure.architecture.families.new') : undefined"
        @action="openCreate"
      />
      <HuvelaRegion
        v-else
        :query="families"
      >
        <template #default>
          <HuvelaTable
            :data="ordered"
            :caption="t('huvela.org.nav.job_families')"
          >
            <template #table>
              <UTable
                :data="ordered"
                :columns="columns"
                :caption="t('huvela.org.nav.job_families')"
              >
                <template #name-cell="{ row }">
                  <span :class="row.original.parentId ? 'pl-4 text-default' : 'font-medium text-highlighted'">
                    {{ row.original.name }}
                  </span>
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
                    class="flex justify-end gap-2"
                  >
                    <UButton
                      v-if="!row.original.isGroup && row.original.active"
                      :label="t('huvela.org.structure.architecture.ladder.open')"
                      color="neutral"
                      variant="outline"
                      @click="openLadder(row.original)"
                    />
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
            <template #card="{ row }">
              <div class="flex flex-col gap-2">
                <span class="font-medium text-highlighted">
                  {{ row.parentName ? `${row.parentName} › ${row.name}` : row.name }}
                </span>
                <span class="text-sm text-muted">
                  {{ t('huvela.org.structure.architecture.code_line', { code: row.code }) }} · {{ t('huvela.org.structure.architecture.job_count', { count: row.jobCount }, row.jobCount) }}
                </span>
                <div
                  v-if="canManage"
                  class="flex flex-wrap gap-2"
                >
                  <UButton
                    v-if="!row.isGroup && row.active"
                    :label="t('huvela.org.structure.architecture.ladder.open')"
                    color="neutral"
                    variant="outline"
                    @click="openLadder(row)"
                  />
                  <UButton
                    :label="t('huvela.org.structure.edit')"
                    :aria-label="t('huvela.org.structure.edit_named', { name: row.name })"
                    color="neutral"
                    variant="outline"
                    @click="openEdit(row)"
                  />
                </div>
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </div>
    <JobFamilyForm
      v-model:open="formOpen"
      :family="editing"
      :families="all.data ?? []"
      :today="today"
      @saved="saved"
    />
    <LadderForm
      v-model:open="ladderOpen"
      :family="editing"
      :levels="levels.data ?? []"
      :today="today"
      @saved="saved"
    />
  </div>
</template>
