<script setup lang="ts">
/**
 * The run board (`/huvela/payroll`): runs by Legal Entity and period, newest first, with where each
 * stands, the people in it, its blocking findings and warnings, the publication and payment facts,
 * the payment date or statutory deadline, and the next thing to do. Filters: Legal Entity, state,
 * Individual Runs only. A table from `@3xl` (the list twin of the run's track); below, one card per
 * run with its track vertical and the current step labelled.
 */
import { computed, reactive, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { useTimeFormat } from '../../../kernel/time';
import OpenRunForm from './OpenRunForm.vue';
import RunStateBar from './RunStateBar.vue';
import { useRunBoard } from './queries';
import { RUN_STATES, type RunBoardRow } from './types';

const { t } = useI18n();
const dates = useTimeFormat();
const session = useImansSession();
const filters = reactive<{ legalEntityId: string; state: string; individual: boolean }>({ legalEntityId: '', state: '', individual: false });
const board = useRunBoard(() => ({ legalEntityId: filters.legalEntityId || undefined, state: filters.state || undefined, individual: filters.individual || undefined }));
const openForm = ref(false);
const canPrepare = computed(() => session.can('huvela.payroll.prepare'));
const stateItems = computed(() => [{ value: 'all', label: t('huvela.payroll.board.all_states') }, ...RUN_STATES.map(value => ({ value, label: t(`huvela.payroll.runs.states.${value}`) }))]);
const stateFilter = computed({
  get: () => filters.state || 'all',
  set: (value: string) => {
    filters.state = value === 'all' ? '' : value;
  },
});

const columns = computed(() => [
  { id: 'period', header: t('huvela.payroll.board.columns.period') },
  { id: 'entity', header: t('huvela.payroll.board.columns.legal_entity') },
  { id: 'state', header: t('huvela.payroll.board.columns.state') },
  { id: 'people', header: t('huvela.payroll.board.columns.people') },
  { id: 'findings', header: t('huvela.payroll.board.columns.findings') },
  { id: 'facts', header: t('huvela.payroll.board.columns.facts') },
  { id: 'due', header: t('huvela.payroll.board.columns.due') },
  { id: 'next', header: t('huvela.payroll.board.columns.next') },
]);

const kindLabel = (row: RunBoardRow) => t(`huvela.payroll.run_kinds.${row.runKind}`);
const dueOf = (row: RunBoardRow) => dates.date(row.paymentDeadline ?? row.paymentDate);
const deadlineNote = (row: RunBoardRow) => (row.paymentDeadline === null && row.paymentDeadlineStatus === 'unconfirmed' ? t('huvela.payroll.runs.deadline_unconfirmed') : null);
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.payroll.board.title')"
      :description="t('huvela.payroll.board.description')"
    >
      <template #actions>
        <UButton
          v-if="canPrepare"
          icon="i-lucide-plus"
          :label="t('huvela.payroll.board.open')"
          @click="openForm = true"
        />
      </template>
    </ImansSectionHeader>
    <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-end">
      <StructurePicker
        v-model="filters.legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.payroll.fields.legal_entity')"
      />
      <UFormField
        name="state"
        :label="t('huvela.payroll.board.state_filter')"
      >
        <USelect
          v-model="stateFilter"
          class="w-56"
          :items="stateItems"
        />
      </UFormField>
      <USwitch
        v-model="filters.individual"
        :label="t('huvela.payroll.board.individual_only')"
      />
    </div>
    <HuvelaRegion
      :query="board"
      :empty="{ icon: 'i-lucide-calculator', title: t('huvela.payroll.board.empty_title'), description: t('huvela.payroll.board.empty_description') }"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.payroll.board.caption')"
        >
          <template #table>
            <UTable
              :data="[...data]"
              :columns="columns"
              :caption="t('huvela.payroll.board.caption')"
            >
              <template #period-cell="{ row }">
                <NuxtLink
                  :to="`/huvela/payroll/runs/${row.original.id}`"
                  class="font-medium text-highlighted hover:underline"
                >
                  {{ row.original.periodKey }}
                </NuxtLink>
                <div class="text-sm text-muted">
                  {{ kindLabel(row.original) }} · {{ t('huvela.payroll.runs.revision', { revision: row.original.revision }) }}
                </div>
              </template>
              <template #entity-cell="{ row }">
                {{ row.original.legalEntityName }}
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  variant="subtle"
                  :color="row.original.state === 'closed' ? 'success' : row.original.state === 'cancelled' ? 'error' : 'primary'"
                  :label="t(`huvela.payroll.runs.states.${row.original.state}`)"
                />
              </template>
              <template #people-cell="{ row }">
                {{ row.original.people }}
              </template>
              <template #findings-cell="{ row }">
                <span v-if="row.original.blocking === null">—</span>
                <span v-else>{{ t('huvela.payroll.board.findings_count', { blocking: row.original.blocking, warnings: row.original.warnings ?? 0 }) }}</span>
              </template>
              <template #facts-cell="{ row }">
                <div class="text-sm">
                  {{ t(`huvela.payroll.runs.publication.${row.original.publication}`) }}
                </div>
                <div class="text-sm text-muted">
                  {{ t(`huvela.payroll.runs.payment.${row.original.payment}`) }}
                </div>
              </template>
              <template #due-cell="{ row }">
                <span :class="row.original.overdue ? 'text-error font-medium' : ''">{{ dueOf(row.original) }}</span>
                <UBadge
                  v-if="row.original.overdue"
                  class="ms-2"
                  color="error"
                  variant="subtle"
                  icon="i-lucide-clock-alert"
                  :label="t('huvela.payroll.board.overdue')"
                />
                <div
                  v-if="deadlineNote(row.original)"
                  class="text-sm text-muted"
                >
                  {{ deadlineNote(row.original) }}
                </div>
              </template>
              <template #next-cell="{ row }">
                <span v-if="row.original.next">{{ t(`huvela.payroll.board.next.${row.original.next}`) }}</span>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex flex-col gap-2 pb-3">
              <NuxtLink
                :to="`/huvela/payroll/runs/${row.id}`"
                class="flex min-h-16 flex-col gap-1 py-3"
              >
                <span class="font-medium text-highlighted">{{ row.periodKey }} · {{ kindLabel(row) }}</span>
                <span class="text-sm text-muted">{{ row.legalEntityName }}</span>
                <span class="text-sm">{{ t(`huvela.payroll.runs.states.${row.state}`) }} · {{ t('huvela.payroll.board.people_count', row.people) }}</span>
                <span
                  class="text-sm"
                  :class="row.overdue ? 'text-error' : 'text-muted'"
                >{{ t('huvela.payroll.board.due_on', { date: dueOf(row) }) }}</span>
                <span
                  v-if="row.next"
                  class="text-sm"
                >{{ t(`huvela.payroll.board.next.${row.next}`) }}</span>
              </NuxtLink>
              <RunStateBar
                :run="row"
                :findings="row.blocking"
                compact
              />
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <OpenRunForm
      v-model:open="openForm"
      @opened="(run) => navigateTo(`/huvela/payroll/runs/${run.id}`)"
    />
  </section>
</template>
