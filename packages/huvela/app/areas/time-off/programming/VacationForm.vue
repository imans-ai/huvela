<script setup lang="ts">
/**
 * Places vacation on a lot, in a slideover: the worker's proposal (For me), a manager's proposal
 * for a report (My team) or HR's programming. Up to three periods, the days sold and the period
 * they are paid with, the 13th-salary advance when it was asked for in January, a student's school
 * holidays; HR also sets the notice date and, holding the override Permission, gives a reason for
 * each exception. The Country Pack's checks run live as the dates change; nothing is saved until
 * the form is sent.
 */
import { computed, ref, watch } from 'vue';
import { parseDate } from '@internationalized/date';
import { z } from 'zod';
import { useHuvelaCommand } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import ChecksList from './ChecksList.vue';
import { checkText, endFor, regimeKey } from './logic';
import { lensBase } from './queries';
import type { Lens, LotRow, ProgrammingResult, ProgrammingReview, WorkerChoice } from './types';

const props = withDefaults(defineProps<{
  lens: Lens;
  relationshipId: string;
  lots: readonly LotRow[];
  lotId?: string | null;
  electionRequested?: boolean;
  canOverride?: boolean;
}>(), { lotId: null, electionRequested: false, canOverride: false });
const emit = defineEmits<{ saved: [result: ProgrammingResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();

interface PeriodState {
  startsOn: string;
  days: number;
}

interface FormState {
  lotId: string;
  periods: PeriodState[];
  soldDays: number;
  soldWithPeriod: number;
  thirteenthAdvance: boolean;
  student: boolean;
  holidayFrom: string;
  holidayTo: string;
  noticeOn: string;
  note: string;
  reasons: Record<string, string>;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const schema = z.object({
  lotId: z.string().min(1),
  periods: z.array(z.object({ startsOn: z.string().regex(DATE), days: z.number().int().min(1).max(60) })).min(1).max(3),
  soldDays: z.number().int().min(0).max(30),
  soldWithPeriod: z.number().int().min(1).max(3),
  thirteenthAdvance: z.boolean(),
  student: z.boolean(),
  holidayFrom: z.string(),
  holidayTo: z.string(),
  noticeOn: z.string(),
  note: z.string().max(1000),
  reasons: z.record(z.string(), z.string()),
});

const initial = (): FormState => ({
  lotId: props.lotId ?? props.lots[0]?.id ?? '',
  periods: [{ startsOn: '', days: Math.min(Math.floor(props.lots[0]?.available ?? 30), 30) }],
  soldDays: 0,
  soldWithPeriod: 1,
  thirteenthAdvance: false,
  student: false,
  holidayFrom: '',
  holidayTo: '',
  noticeOn: '',
  note: '',
  reasons: {},
});

const form = useImansForm(schema, initial());
let idempotencyKey = '';

const lot = computed(() => props.lots.find(item => item.id === form.state.lotId) ?? null);
const lotItems = computed(() => props.lots.map(item => ({
  value: item.id,
  label: t('huvela.time_off_programming.form.lot_option', { days: item.available, sequence: item.sequence }, Math.ceil(item.available)),
})));
const periodItems = computed(() => form.state.periods.map((_, index) => ({ value: index + 1, label: t('huvela.time_off_programming.checks.period', { number: index + 1 }) })));
const isHr = computed(() => props.lens === 'hr');

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  review.value = null;
  idempotencyKey = '';
});

/** The body both the preview and the command take. */
const placed = computed(() => form.state.periods
  .filter(period => DATE.test(period.startsOn) && period.days > 0)
  .map(period => ({ startsOn: period.startsOn, endsOn: endFor(period.startsOn, period.days) })));

const student = computed(() => (form.state.student
  ? { underAge: true, schoolHolidays: DATE.test(form.state.holidayFrom) && DATE.test(form.state.holidayTo) ? [{ from: form.state.holidayFrom, to: form.state.holidayTo }] : null }
  : null));

const previewCommand = useHuvelaCommand<Record<string, unknown>, ProgrammingReview>('POST', () => `${lensBase(props.lens)}/preview`);
const review = ref<ProgrammingReview | null>(null);
let timer: ReturnType<typeof setTimeout> | null = null;

watch(() => [form.state.lotId, placed.value, form.state.soldDays, form.state.noticeOn, student.value], () => {
  if (timer) clearTimeout(timer);
  if (!open.value || !form.state.lotId || placed.value.length === 0) {
    review.value = null;
    return;
  }
  timer = setTimeout(async () => {
    review.value = await previewCommand.run({
      relationshipId: props.relationshipId,
      lotId: form.state.lotId,
      door: isHr.value ? 'employer' : 'proposal',
      periods: placed.value,
      soldDays: form.state.soldDays,
      noticeOn: DATE.test(form.state.noticeOn) ? form.state.noticeOn : null,
      student: student.value,
    }) ?? null;
  }, 400);
}, { deep: true });

const reviewed = computed(() => (review.value?.status === 'reviewed' ? review.value : null));
const hasErrors = computed(() => reviewed.value?.issues.some(issue => issue.level === 'error') ?? false);
const toDecide = computed(() => (isHr.value && props.canOverride
  ? (reviewed.value?.issues ?? []).filter(issue => issue.level === 'exception' || issue.level === 'needs_review')
  : []));
const reasonKey = (code: string, periodIndex: number | null) => `${code}:${periodIndex ?? 'all'}`;
const reasonErrors = ref(false);
watch(open, () => {
  reasonErrors.value = false;
});
const reasonFor = (key: string) => (form.state.reasons[key] ?? '').trim();
const invalidReason = (key: string) => !reasonFor(key) || reasonFor(key).length > 1000;
const choiceLabel = (choice: WorkerChoice) => t(`huvela.time_off_programming.choices.${choice}`);

function addPeriod() {
  if (form.state.periods.length < 3) form.state.periods.push({ startsOn: '', days: 5 });
}

function removePeriod(index: number) {
  form.state.periods.splice(index, 1);
  if (form.state.soldWithPeriod > form.state.periods.length) form.state.soldWithPeriod = 1;
}

const propose = useHuvelaCommand<Record<string, unknown>, ProgrammingResult>('POST', () => `${lensBase(props.lens)}/propose`);
const program = useHuvelaCommand<Record<string, unknown>, ProgrammingResult>('POST', () => `${lensBase('hr')}/program`);
const pending = computed(() => propose.pending || program.pending);

async function onSubmit() {
  form.formError.value = null;
  if (hasErrors.value) {
    form.formError.value = t('huvela.time_off_programming.form.fix_errors');
    return;
  }
  const body: Record<string, unknown> = {
    relationshipId: props.relationshipId,
    lotId: form.state.lotId,
    periods: placed.value,
    soldDays: form.state.soldDays,
    soldWithPeriod: form.state.soldWithPeriod,
    thirteenthAdvance: form.state.thirteenthAdvance,
    student: student.value,
    note: form.state.note.trim() || null,
  };
  const command = isHr.value ? program : propose;
  if (isHr.value) {
    body.noticeOn = DATE.test(form.state.noticeOn) ? form.state.noticeOn : null;
    reasonErrors.value = true;
    if (toDecide.value.some(issue => invalidReason(reasonKey(issue.code, issue.periodIndex)))) return;
    body.exceptions = toDecide.value.map(issue => ({ code: issue.code, periodIndex: issue.periodIndex, reason: reasonFor(reasonKey(issue.code, issue.periodIndex)) }));
  }
  // The form can be mounted already open; generate a key even when the open watcher never ran.
  idempotencyKey ||= `time-off:${globalThis.crypto.randomUUID()}`;
  const saved = await command.run(body, { idempotencyKey });
  if (!saved) {
    form.formError.value = command.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="isHr ? t('huvela.time_off_programming.form.program_title') : t('huvela.time_off_programming.form.propose_title')"
    :form-id="form.id"
    :submit-label="isHr ? t('huvela.time_off_programming.form.program_submit') : t('huvela.time_off_programming.form.propose_submit')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ isHr ? t('huvela.time_off_programming.form.program_intro') : t('huvela.time_off_programming.form.propose_intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        v-if="lotItems.length > 1"
        name="lotId"
        :label="t('huvela.time_off_programming.form.lot')"
        required
      >
        <USelect
          v-model="form.state.lotId"
          class="w-full"
          :items="lotItems"
        />
      </UFormField>
      <p
        v-if="lot"
        class="text-muted"
      >
        {{ t(regimeKey(lot.regimeCode, 'split_rule')) }}
      </p>

      <fieldset class="flex flex-col gap-3">
        <legend class="font-medium text-highlighted">
          {{ t('huvela.time_off_programming.form.periods') }}
        </legend>
        <div
          v-for="(period, index) in form.state.periods"
          :key="index"
          class="flex flex-col gap-2 @3xl:flex-row @3xl:items-end"
        >
          <UFormField
            :name="`periods.${index}.startsOn`"
            :label="t('huvela.time_off_programming.form.starts_on', { number: index + 1 })"
            required
          >
            <UInputDate
              :model-value="period.startsOn ? parseDate(period.startsOn) : undefined"
              class="w-full"
              @update:model-value="period.startsOn = $event?.toString() ?? ''"
            />
          </UFormField>
          <UFormField
            :name="`periods.${index}.days`"
            :label="t('huvela.time_off_programming.form.days')"
            required
          >
            <UInputNumber
              v-model="period.days"
              :min="1"
              :max="60"
              class="w-full"
            />
          </UFormField>
          <UButton
            v-if="form.state.periods.length > 1"
            :label="t('huvela.time_off_programming.form.remove_period')"
            icon="i-lucide-trash-2"
            color="neutral"
            variant="ghost"
            @click="removePeriod(index)"
          />
        </div>
        <div>
          <UButton
            v-if="form.state.periods.length < 3"
            :label="t('huvela.time_off_programming.form.add_period')"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            @click="addPeriod"
          />
        </div>
      </fieldset>

      <UFormField
        v-if="lot?.cashOut && lot.cashOut.maxDays > 0"
        name="soldDays"
        :label="t('huvela.time_off_programming.form.sold_days')"
        :description="t('huvela.time_off_programming.form.sold_days_help', { days: lot.cashOut.maxDays }, lot.cashOut.maxDays)"
      >
        <UInputNumber
          v-model="form.state.soldDays"
          :min="0"
          :max="lot.cashOut.maxDays"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="form.state.soldDays > 0 && form.state.periods.length > 1"
        name="soldWithPeriod"
        :label="t('huvela.time_off_programming.form.sold_with_period')"
      >
        <USelect
          v-model="form.state.soldWithPeriod"
          class="w-full"
          :items="periodItems"
        />
      </UFormField>
      <UCheckbox
        v-if="electionRequested"
        v-model="form.state.thirteenthAdvance"
        :label="t('huvela.time_off_programming.form.thirteenth_advance')"
      />
      <UCheckbox
        v-model="form.state.student"
        :label="t('huvela.time_off_programming.form.student')"
        :description="t('huvela.time_off_programming.form.student_help')"
      />
      <div
        v-if="form.state.student && isHr"
        class="flex flex-col gap-2 @3xl:flex-row"
      >
        <UFormField
          name="holidayFrom"
          :label="t('huvela.time_off_programming.form.school_holidays_from')"
        >
          <UInput
            v-model="form.state.holidayFrom"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="holidayTo"
          :label="t('huvela.time_off_programming.form.school_holidays_to')"
        >
          <UInput
            v-model="form.state.holidayTo"
            type="date"
            class="w-full"
          />
        </UFormField>
      </div>
      <UFormField
        v-if="isHr"
        name="noticeOn"
        :label="t('huvela.time_off_programming.form.notice_on')"
        :description="t('huvela.time_off_programming.form.notice_on_help')"
      >
        <UInput
          v-model="form.state.noticeOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.time_off_programming.form.note')"
        :hint="t('huvela.time_off_programming.form.optional')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="2"
        />
      </UFormField>

      <section
        v-if="review"
        class="flex flex-col gap-3"
        aria-live="polite"
      >
        <h3 class="font-medium text-highlighted">
          {{ t('huvela.time_off_programming.checks.title') }}
        </h3>
        <p
          v-if="review.status === 'unsupported'"
          class="text-muted"
        >
          {{ t('huvela.time_off_programming.errors.regime_unsupported') }}
        </p>
        <p
          v-else-if="review.status === 'stale_dataset'"
          class="text-muted"
        >
          {{ t('huvela.time_off_programming.errors.stale_dataset') }}
        </p>
        <template v-else-if="reviewed && lot">
          <ChecksList
            :issues="reviewed.issues"
            :regime-code="lot.regimeCode"
          />
          <p
            v-for="(period, index) in reviewed.periods"
            :key="period.startsOn"
            class="text-sm text-muted"
          >
            {{ t('huvela.time_off_programming.form.period_summary', { number: index + 1, days: period.days, payBy: format.date(period.payBy) }, period.days) }}
            <span v-if="period.lateDays > 0">{{ t('huvela.time_off_programming.form.late_days', { days: period.lateDays }, period.lateDays) }}</span>
          </p>
          <p
            v-if="reviewed.acceptances.length > 0"
            class="text-sm"
          >
            {{ t('huvela.time_off_programming.form.acceptances', { choices: reviewed.acceptances.map(choiceLabel).join(', ') }) }}
          </p>
          <div
            v-for="issue in toDecide"
            :key="reasonKey(issue.code, issue.periodIndex)"
          >
            <UFormField
              :name="`reasons.${reasonKey(issue.code, issue.periodIndex)}`"
              :label="t('huvela.time_off_programming.form.exception_reason', { check: checkText(lot.regimeCode, issue, (key, params, count) => count === undefined ? t(key, params) : t(key, params, count)) })"
              :error="reasonErrors && invalidReason(reasonKey(issue.code, issue.periodIndex)) ? t('huvela.time_off_programming.form.exception_reason_required') : undefined"
              required
            >
              <UTextarea
                v-model="form.state.reasons[reasonKey(issue.code, issue.periodIndex)]"
                :maxlength="1000"
                class="w-full"
                :rows="2"
              />
            </UFormField>
          </div>
        </template>
      </section>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
