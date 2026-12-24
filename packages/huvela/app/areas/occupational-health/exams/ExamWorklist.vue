<script setup lang="ts">
import { HuvelaRegion, HuvelaTable, useHuvelaCommand } from '../../../kernel/screens';
import type { useExamWorklist, ExamWorklistRow, ExamView } from './worklist';
import ExamAction from './ExamAction.vue';

const { t, locale } = useI18n();
const props = defineProps<{ worklist: ReturnType<typeof useExamWorklist> }>();
const { list, query, view, views } = props.worklist;
const key = 'huvela.occupational_health.worklist';
const session = useImansSession();
const selected = ref<ExamWorklistRow>();
const open = ref(false);
const canEdit = computed(() => ['needs', 'exams'].includes(view.value) && session.can('huvela.occupational_health.exams_manage'));
function edit(row: ExamWorklistRow) {
  selected.value = row;
  open.value = true;
}
const editable = (row: ExamWorklistRow) => canEdit.value && row.version && ['required', 'scheduled'].includes(row.state);
const create = useHuvelaCommand<{ relationshipId: string; anchor: string; purpose: string }, { id: string }>('POST', '/api/huvela/ui/occupational-health/exams');
const referral = useHuvelaCommand<{ examId: string }, { url: string }>('POST', '/api/huvela/ui/occupational-health/referrals');
async function openReferral(row: ExamWorklistRow) {
  const link = await referral.run({ examId: row.id });
  if (link) window.open(link.url, '_blank', 'noopener');
}
const confirm = useImansConfirm();
async function openNeed(row: ExamWorklistRow) {
  if (!row.occasion || !await confirm({ title: t(`${key}.open_exam`), description: t(`${key}.confirm_exam`, { worker: row.name ?? t(`${key}.restricted`) }), confirmLabel: t(`${key}.open_exam`) })) return;
  if (!await create.run({ ...row.occasion, purpose: row.purpose }, { idempotencyKey: crypto.randomUUID() })) return;
  changeView('exams');
}
const options = computed(() => views.map(value => ({ value, label: t(`${key}.${value}`) })));
const columns = computed(() => ['name', 'purpose', 'state', 'date', 'detail', ...(canEdit.value || view.value === 'referrals' ? ['action'] : [])].map(accessorKey => ({ accessorKey, header: t(`${key}.${accessorKey}`) })));
function changeView(value: ExamView) {
  view.value = value;
  list.page.value = 1;
}
function display(row: ExamWorklistRow) {
  const date = row.date;
  const formatted = date && (date.length === 10
    ? new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date))
    : new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(date)) + ' UTC');
  const extraStates = ['unknown', 'cancelled', 'satisfied', 'attended', 'no_show'];
  return { ...row, raw: row, name: row.name ?? t(`${key}.restricted`), purpose: t(`huvela.occupational_health.mine.purpose.${row.purpose}`),
    state: t(extraStates.includes(row.state) ? `${key}.${row.state}` : `huvela.occupational_health.mine.state.${row.state}`),
    date: formatted ?? '—', detail: row.detail ?? row.procedures?.join(', ') ?? '—' };
}
</script>

<template>
  <ImansToolbar v-model:search="list.q.value">
    <template #filters>
      <USelect
        :model-value="view"
        :items="options"
        :aria-label="t(`${key}.view`)"
        @update:model-value="changeView"
      />
    </template>
    <template #actions>
      <UButton
        v-if="view === 'imports' && session.can('huvela.import.prepare') && session.can('huvela.occupational_health.exams_manage')"
        to="/huvela/people/imports"
        variant="outline"
        :label="t('huvela.occupational_health.results_sheet.title')"
      />
    </template>
  </ImansToolbar>
  <p
    v-if="view === 'imports'"
    class="text-muted"
  >
    {{ t('huvela.occupational_health.results_sheet.help') }}
  </p>
  <ImansFormError :message="create.message" />
  <ImansFormError :message="referral.message" />
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-stethoscope', title: t(`${key}.empty`), description: t(`${key}.empty_exams`) }"
  >
    <template #default="{ data }">
      <ImansNoResults
        v-if="!data.items.length"
        @clear-filters="list.clear()"
      />
      <HuvelaTable
        v-else
        :data="data.items.map(display)"
        :caption="t(`${key}.${view}`)"
      >
        <template #table>
          <UTable
            :data="data.items.map(display)"
            :columns="columns"
            :caption="t(`${key}.${view}`)"
          >
            <template #action-cell="{ row }">
              <UButton
                v-if="editable(row.original.raw)"
                size="sm"
                variant="outline"
                :label="t('huvela.occupational_health.exam_action.title')"
                @click="edit(row.original.raw)"
              />
              <UButton
                v-else-if="canEdit && row.original.raw.occasion"
                size="sm"
                variant="outline"
                :label="t(`${key}.open_exam`)"
                :disabled="create.pending"
                @click="openNeed(row.original.raw)"
              />
              <UButton
                v-else-if="view === 'referrals'"
                size="sm"
                variant="outline"
                :label="t(`${key}.download_referral`)"
                :disabled="referral.pending"
                @click="openReferral(row.original.raw)"
              />
            </template>
          </UTable>
        </template>
        <template #card="{ row }">
          <p class="font-medium">
            {{ row.name }}
          </p>
          <p>{{ row.purpose }} · {{ row.state }}</p>
          <p>{{ row.date }} · {{ row.detail }}</p>
          <UButton
            v-if="editable(row.raw)"
            size="sm"
            variant="outline"
            :label="t('huvela.occupational_health.exam_action.title')"
            @click="edit(row.raw)"
          />
          <UButton
            v-else-if="canEdit && row.raw.occasion"
            size="sm"
            variant="outline"
            :label="t(`${key}.open_exam`)"
            :disabled="create.pending"
            @click="openNeed(row.raw)"
          />
          <UButton
            v-else-if="view === 'referrals'"
            size="sm"
            variant="outline"
            :label="t(`${key}.download_referral`)"
            :disabled="referral.pending"
            @click="openReferral(row.raw)"
          />
        </template>
      </HuvelaTable>
    </template>
  </HuvelaRegion>
  <ExamAction
    v-model:open="open"
    :row="selected"
    @saved="query.refresh()"
  />
</template>
