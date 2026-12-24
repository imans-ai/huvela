<script setup lang="ts">
/**
 * Asks for other dates for an approved request, in a slideover: the worker sees the dates now and
 * the dates asked, in plain sentences, before sending. The original stays in force until the change
 * is decided by the request's route; the server counts the days and checks the balance and
 * collisions when it is sent.
 */
import { computed, reactive, watch } from 'vue';
import { useTimeFormat } from '../../../../kernel/time';
import { newIdempotencyKey } from '../../absences/failure';
import { useAmendRequest } from './queries';
import type { ChangePeriodView, ChangeResult } from './types';

const props = defineProps<{ requestId: string; version: number; periods: readonly ChangePeriodView[] }>();
const emit = defineEmits<{ saved: [result: ChangeResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.time_off_changes.amend';
const amend = useAmendRequest(() => props.requestId);

interface FormState {
  startsOn: string;
  endsOn: string;
  note: string;
}
const state = reactive<FormState>({ startsOn: '', endsOn: '', note: '' });
let key = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  const first = props.periods[0];
  const last = props.periods[props.periods.length - 1];
  Object.assign(state, { startsOn: first?.startsOn ?? '', endsOn: last?.endsOn ?? '', note: '' });
  key = newIdempotencyKey();
});

const before = computed(() => props.periods.map(period => t(`${KEY}.range`, { from: format.date(period.startsOn), to: format.date(period.endsOn) })));
const after = computed(() => (state.startsOn && state.endsOn ? t(`${KEY}.range`, { from: format.date(state.startsOn), to: format.date(state.endsOn) }) : null));

async function onSubmit() {
  const saved = await amend.run(
    { periods: [{ startsOn: state.startsOn, endsOn: state.endsOn, dayPart: 'full' }], note: state.note.trim() || null },
    { expectedVersion: props.version, idempotencyKey: key },
  );
  if (!saved) return;
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.title`)"
    form-id="time-off-amend-form"
    :submit-label="t(`${KEY}.submit`)"
    :loading="amend.pending"
  >
    <template #intro>
      {{ t(`${KEY}.intro`) }}
    </template>
    <UForm
      id="time-off-amend-form"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <div class="flex flex-col gap-4 @3xl:flex-row">
        <UFormField
          name="startsOn"
          :label="t(`${KEY}.starts_on`)"
          required
          class="flex-1"
        >
          <UInput
            v-model="state.startsOn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="endsOn"
          :label="t(`${KEY}.ends_on`)"
          required
          class="flex-1"
        >
          <UInput
            v-model="state.endsOn"
            type="date"
            :min="state.startsOn || undefined"
            class="w-full"
          />
        </UFormField>
      </div>
      <section
        class="flex flex-col gap-2 rounded-md border border-default p-4"
        :aria-label="t(`${KEY}.comparison`)"
      >
        <p class="text-sm text-muted">
          {{ t(`${KEY}.now`) }}
        </p>
        <p
          v-for="line in before"
          :key="line"
          class="text-default"
        >
          {{ line }}
        </p>
        <p class="text-sm text-muted">
          {{ t(`${KEY}.asked`) }}
        </p>
        <p class="font-medium text-highlighted">
          {{ after ?? t(`${KEY}.choose_dates`) }}
        </p>
        <p class="text-sm text-muted">
          {{ t(`${KEY}.balance_note`) }}
        </p>
      </section>
      <UFormField
        name="note"
        :label="t(`${KEY}.note`)"
        :description="t(`${KEY}.note_help`)"
      >
        <UTextarea
          v-model="state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="amend.message" />
    </UForm>
  </ImansFormSlideover>
</template>
