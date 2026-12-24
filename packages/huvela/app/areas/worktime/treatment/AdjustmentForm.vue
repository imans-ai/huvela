<script setup lang="ts">
/**
 * The worker's "request an adjustment" flow, phone first: pick a day, then one thing to ask: a mark
 * that was not recorded (an inclusion, with its real time and a reason), a mark that should not
 * count (a disregard of one of the day's punches, with a reason), a justification of a deviation
 * inside the day, or time worked without punches (Declared Time). The original punch is never
 * edited; the request goes to the line manager. The form never offers "fill with the scheduled
 * times". A screen may open it pre-filled (`prefill`: the day, the action a finding suggests, the
 * time of a gap); opening it writes nothing.
 */
import { computed, reactive, ref, watch } from 'vue';
import { useAdjustmentContext, useDeclareTime, useRequestTreatment } from './queries';
import { DEVIATIONS, DISPOSITIONS, type Deviation, type Disposition, type FormPrefill, instantOf, reasonLabel } from './types';

type Action = 'include' | 'disregard' | 'justify' | 'declare';

interface FormState {
  day: string;
  action: Action;
  time: string;
  direction: 'in' | 'out';
  journalId: string;
  deviation: Deviation;
  disposition: Disposition;
  from: string;
  to: string;
  reasonCode: string;
  note: string;
}

const props = withDefaults(defineProps<{ prefill?: FormPrefill | null }>(), { prefill: null });
const emit = defineEmits<{ sent: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.treatment.form';
const today = () => new Date().toISOString().slice(0, 10);
const state = reactive<FormState>({
  day: props.prefill?.day ?? today(),
  action: props.prefill?.action ?? 'include',
  time: '',
  direction: 'out',
  journalId: '',
  deviation: 'late',
  disposition: 'none',
  from: '',
  to: '',
  reasonCode: '',
  note: '',
});
const failure = ref<string | null>(null);

watch(open, (opened) => {
  if (!opened) return;
  const prefill = props.prefill;
  Object.assign(state, {
    day: prefill?.day ?? today(),
    action: prefill?.action ?? 'include',
    time: prefill?.time ?? '',
    deviation: prefill?.deviation ?? 'late',
    journalId: '',
    reasonCode: '',
    note: '',
    from: '',
    to: '',
  });
  failure.value = null;
}, { immediate: true });

const context = useAdjustmentContext(() => state.day);
const request = useRequestTreatment();
const declare = useDeclareTime();
const pending = computed(() => request.pending || declare.pending);

const actions = computed(() => (['include', 'disregard', 'justify', 'declare'] as const).map(value => ({ value, label: t(`${KEY}.actions.${value}`) })));
const marks = computed(() => (context.data?.marks ?? []).map(mark => ({ value: mark.journalId, label: `${mark.localDate} ${mark.localTime.slice(0, 5)}` })));
const reasons = computed(() => (context.data?.reasons ?? []).map(reason => ({ value: reason.code, label: reasonLabel(reason, locale.value, t) })));
const deviations = computed(() => DEVIATIONS.map(value => ({ value, label: t(`huvela.worktime.treatment.deviations.${value}`) })));
const dispositions = computed(() => DISPOSITIONS.map(value => ({ value, label: t(`huvela.worktime.treatment.dispositions.${value}`) })));
const directions = computed(() => (['in', 'out'] as const).map(value => ({ value, label: t(`${KEY}.directions.${value}`) })));
const zone = computed(() => context.data?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);

async function onSubmit() {
  const relationshipId = context.data?.relationshipId;
  if (!relationshipId) return;
  failure.value = null;
  let sent: unknown;
  if (state.action === 'declare') {
    sent = await declare.run({
      relationshipId,
      day: state.day,
      startsAt: instantOf(state.day, state.from, zone.value),
      endsAt: instantOf(state.day, state.to, zone.value),
      timeZone: zone.value,
      reasonCode: state.reasonCode,
      note: state.note || null,
    });
    if (!sent) failure.value = declare.message ?? null;
  }
  else {
    sent = await request.run({
      relationshipId,
      day: state.day,
      operations: state.action === 'include'
        ? [{ kind: 'include', instant: instantOf(state.day, state.time, zone.value), timeZone: zone.value, direction: state.direction, reasonCode: state.reasonCode, note: state.note || null }]
        : state.action === 'disregard'
          ? [{ kind: 'disregard', targetJournalId: state.journalId, reasonCode: state.reasonCode, note: state.note || null }]
          : [],
      justifications: state.action === 'justify'
        ? [{ deviation: state.deviation, reasonCode: state.reasonCode, disposition: state.disposition, note: state.note || null }]
        : [],
      reason: state.note || null,
    });
    if (!sent) failure.value = request.message ?? null;
  }
  if (!sent) return;
  open.value = false;
  emit('sent');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.title`)"
    form-id="worktime-adjustment-form"
    :submit-label="t(`${KEY}.submit`)"
    :loading="pending"
    :dirty="state.reasonCode !== '' || state.note !== ''"
  >
    <template #intro>
      {{ t(`${KEY}.intro`) }}
    </template>
    <UForm
      id="worktime-adjustment-form"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <ImansFormError
        v-if="failure"
        :message="failure"
      />
      <UFormField
        name="day"
        :label="t(`${KEY}.day`)"
        required
      >
        <UInput
          v-model="state.day"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="action"
        :label="t(`${KEY}.action`)"
        required
      >
        <URadioGroup
          v-model="state.action"
          :items="actions"
        />
      </UFormField>
      <template v-if="state.action === 'include'">
        <UFormField
          name="time"
          :label="t(`${KEY}.time`)"
          :description="t(`${KEY}.time_help`, { zone })"
          required
        >
          <UInput
            v-model="state.time"
            type="time"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="direction"
          :label="t(`${KEY}.direction`)"
        >
          <USelect
            v-model="state.direction"
            :items="directions"
            class="w-full"
          />
        </UFormField>
      </template>
      <UFormField
        v-if="state.action === 'disregard'"
        name="journalId"
        :label="t(`${KEY}.mark`)"
        :description="marks.length === 0 ? t(`${KEY}.no_marks`) : t(`${KEY}.mark_help`)"
        required
      >
        <USelect
          v-model="state.journalId"
          :items="marks"
          class="w-full"
        />
      </UFormField>
      <template v-if="state.action === 'justify'">
        <UFormField
          name="deviation"
          :label="t(`${KEY}.deviation`)"
          required
        >
          <USelect
            v-model="state.deviation"
            :items="deviations"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="disposition"
          :label="t(`${KEY}.disposition`)"
          :description="t(`${KEY}.disposition_help`)"
          required
        >
          <USelect
            v-model="state.disposition"
            :items="dispositions"
            class="w-full"
          />
        </UFormField>
      </template>
      <template v-if="state.action === 'declare'">
        <UFormField
          name="from"
          :label="t(`${KEY}.from`)"
          required
        >
          <UInput
            v-model="state.from"
            type="time"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="to"
          :label="t(`${KEY}.to`)"
          required
        >
          <UInput
            v-model="state.to"
            type="time"
            class="w-full"
          />
        </UFormField>
      </template>
      <UFormField
        name="reasonCode"
        :label="t(`${KEY}.reason`)"
        required
      >
        <USelect
          v-model="state.reasonCode"
          :items="reasons"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t(`${KEY}.note`)"
        :hint="t(`${KEY}.optional`)"
      >
        <UTextarea
          v-model="state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
    </UForm>
  </ImansFormSlideover>
</template>
