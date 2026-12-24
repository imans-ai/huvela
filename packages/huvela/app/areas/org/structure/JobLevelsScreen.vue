<script setup lang="ts">
/**
 * The Job Levels page body: the levels of each Career Track in rank order, with the comparable rank
 * that puts tracks side by side (display only, never equal work), the scope text, the Jobs that use
 * each level today, and the create and edit form.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import JobLevelForm from './JobLevelForm.vue';
import { CAREER_TRACKS, type JobLevelRow } from './model';
import { useJobLevels } from './queries';

const { t } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.org.manage'));

const showInactive = ref(false);
const levels = useJobLevels(() => ({ includeInactive: showInactive.value }));
const today = new Date().toISOString().slice(0, 10);
const byTrack = computed(() => CAREER_TRACKS
  .map(track => ({ track, rows: (levels.data ?? []).filter(level => level.track === track) }))
  .filter(group => group.rows.length > 0));

const formOpen = ref(false);
const editing = ref<JobLevelRow | null>(null);

function openCreate() {
  editing.value = null;
  formOpen.value = true;
}

function openEdit(level: JobLevelRow) {
  editing.value = level;
  formOpen.value = true;
}

const columns = computed(() => [
  { accessorKey: 'rankInTrack', header: t('huvela.org.structure.architecture.rank') },
  { accessorKey: 'name', header: t('huvela.org.structure.architecture.name') },
  { accessorKey: 'comparableRank', header: t('huvela.org.structure.architecture.comparable_rank') },
  { accessorKey: 'scopeText', header: t('huvela.org.structure.architecture.scope_text') },
  { accessorKey: 'jobCount', header: t('huvela.org.structure.architecture.jobs') },
  { id: 'actions', header: '' },
]);
</script>

<template>
  <div>
    <ImansToolbar :hidden="levels.status === 'empty' && !showInactive">
      <template #filters>
        <USwitch
          v-model="showInactive"
          :label="t('huvela.org.structure.show_inactive')"
        />
      </template>
      <template #actions>
        <UButton
          v-if="canManage"
          :label="t('huvela.org.structure.architecture.levels.new')"
          icon="i-lucide-plus"
          color="primary"
          @click="openCreate"
        />
      </template>
    </ImansToolbar>
    <ImansEmptyState
      v-if="levels.status === 'empty' && !showInactive"
      icon="i-lucide-signal"
      :heading-level="2"
      :title="t('huvela.org.structure.architecture.levels.empty.title')"
      :description="t('huvela.org.structure.architecture.levels.empty.description')"
      :action-label="canManage ? t('huvela.org.structure.architecture.levels.new') : undefined"
      @action="openCreate"
    />
    <HuvelaRegion
      v-else
      :query="levels"
    >
      <template #default>
        <div class="flex flex-col gap-8">
          <section
            v-for="group in byTrack"
            :key="group.track"
          >
            <ImansSectionHeader
              :title="t(`huvela.org.structure.architecture.tracks.${group.track}`)"
              :level="2"
            />
            <HuvelaTable
              :data="group.rows"
              :caption="t(`huvela.org.structure.architecture.tracks.${group.track}`)"
            >
              <template #table>
                <UTable
                  :data="group.rows"
                  :columns="columns"
                  :caption="t(`huvela.org.structure.architecture.tracks.${group.track}`)"
                >
                  <template #comparableRank-cell="{ row }">
                    {{ row.original.comparableRank ?? '' }}
                  </template>
                  <template #scopeText-cell="{ row }">
                    <span class="text-muted">
                      {{ row.original.scopeText ?? '' }}
                    </span>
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
              <template #card="{ row }">
                <div class="flex flex-col gap-2">
                  <span class="font-medium text-highlighted">
                    {{ row.name }}
                  </span>
                  <span class="text-sm text-muted">
                    {{ t('huvela.org.structure.architecture.rank_line', { rank: row.rankInTrack }) }} · {{ t('huvela.org.structure.architecture.job_count', { count: row.jobCount }, row.jobCount) }}
                  </span>
                  <span
                    v-if="row.scopeText"
                    class="text-sm text-default"
                  >
                    {{ row.scopeText }}
                  </span>
                  <div v-if="canManage">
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
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <JobLevelForm
      v-model:open="formOpen"
      :level="editing"
      :today="today"
      @saved="levels.refresh()"
    />
  </div>
</template>
