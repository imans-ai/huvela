<script setup lang="ts">
/**
 * One action on an absence, in a slideover: change its last day, record the return, interrupt it
 * from a date, correct dates recorded wrongly, or cancel it. Each asks the server first what the
 * write would change; when the dates are before today the slideover shows the dates touched and the
 * closed periods of other areas it lands in, and the second submit sends the preview's token. Sends
 * the absence's version, so a concurrent change is a conflict.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { useTimeFormat } from '../../../kernel/time';
import { showFailure } from './failure';
import { useAbsenceAction, usePreviewAbsence } from './queries';
import type { AbsenceAction, AbsencePreview, AbsenceResult, AbsenceRow } from './types';

interface ActionState {
  endsOn: string;
  actualReturnOn: string;
  on: string;
  cause: string;
  startsOn: string;
  reason: string;
}

const props = defineProps<{ absence: AbsenceRow; action: AbsenceAction }>();
const emit = defineEmits<{ saved: [absence: AbsenceResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();

const schema = z.object({
  endsOn: z.string(),
  actualReturnOn: z.string(),
  on: z.string(),
  cause: z.string().max(500),
  startsOn: z.string(),
  reason: z.string().max(500),
});

const initial = (): ActionState => ({
  endsOn: props.absence.endsOn ?? '',
  actualReturnOn: '',
  on: '',
  cause: '',
  startsOn: props.absence.startsOn,
  reason: '',
});

const form = useImansForm(schema, initial());
const preview = ref<AbsencePreview | null>(null);

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  preview.value = null;
});
watch(() => ({ ...form.state }), () => {
  preview.value = null;
}, { deep: true });

const route = computed(() => (props.action === 'return' ? 'change' : props.action));
const command = useAbsenceAction(() => props.absence.id, route);
const ask = usePreviewAbsence();
const pending = computed(() => command.pending || ask.pending);

function payload(state: ActionState): Record<string, unknown> {
  switch (props.action) {
    case 'change': return { endsOn: state.endsOn || null };
    case 'return': return { actualReturnOn: state.actualReturnOn };
    case 'interrupt': return { on: state.on, cause: state.cause.trim() };
    case 'correct': return { startsOn: state.startsOn, endsOn: state.endsOn || null, reason: state.reason.trim() };
    case 'cancel': return { reason: state.reason.trim() };
  }
}

const touchedText = computed(() => {
  const touched = preview.value?.touched;
  if (!touched) return '';
  return touched.to
    ? t('huvela.time_off.absences.preview.touched_between', { from: format.date(touched.from), to: format.date(touched.to) })
    : t('huvela.time_off.absences.preview.touched_from', { from: format.date(touched.from) });
});

const title = computed(() => t(`huvela.time_off.absences.actions.${props.action}`));
const submitLabel = computed(() => (preview.value ? t('huvela.time_off.absences.form.confirm') : t(`huvela.time_off.absences.actions.${props.action}_submit`)));

async function onSubmit() {
  const fields = Object.keys(form.state);
  const body = { absenceId: props.absence.id, ...payload(form.state) };
  let token = preview.value?.token ?? null;
  if (!preview.value) {
    const answer = await ask.run({ action: route.value, ...body });
    if (!answer) {
      showFailure(form, ask, fields);
      return;
    }
    if (answer.retroactive) {
      preview.value = answer;
      return;
    }
    token = answer.token;
  }
  if (preview.value && !preview.value.allowed) return;
  const saved = await command.run({ ...body, previewToken: token }, { expectedVersion: props.absence.version });
  if (!saved) {
    showFailure(form, command, fields);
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
    :title="title"
    :form-id="form.id"
    :submit-label="submitLabel"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`huvela.time_off.absences.actions.${action}_intro`) }}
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
        v-if="action === 'correct'"
        name="startsOn"
        :label="t('huvela.time_off.absences.fields.starts_on')"
        required
      >
        <UInput
          v-model="form.state.startsOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="action === 'change' || action === 'correct'"
        name="endsOn"
        :label="t('huvela.time_off.absences.fields.ends_on')"
        :description="t('huvela.time_off.absences.fields.ends_on_help')"
      >
        <UInput
          v-model="form.state.endsOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="action === 'return'"
        name="actualReturnOn"
        :label="t('huvela.time_off.absences.fields.actual_return_on')"
        :description="t('huvela.time_off.absences.fields.actual_return_on_help')"
        required
      >
        <UInput
          v-model="form.state.actualReturnOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <template v-if="action === 'interrupt'">
        <UFormField
          name="on"
          :label="t('huvela.time_off.absences.fields.interrupted_on')"
          :description="t('huvela.time_off.absences.fields.interrupted_on_help')"
          required
        >
          <UInput
            v-model="form.state.on"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="cause"
          :label="t('huvela.time_off.absences.fields.cause')"
          required
        >
          <UInput
            v-model="form.state.cause"
            class="w-full"
          />
        </UFormField>
      </template>
      <UFormField
        v-if="action === 'correct' || action === 'cancel'"
        name="reason"
        :label="t('huvela.time_off.absences.fields.reason')"
        :description="t(`huvela.time_off.absences.actions.${action}_reason_help`)"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UAlert
        v-if="preview"
        :color="preview.allowed ? 'warning' : 'error'"
        variant="subtle"
        icon="i-lucide-history"
        :title="preview.allowed ? t('huvela.time_off.absences.preview.title') : t('huvela.time_off.absences.preview.blocked_title')"
      >
        <template #description>
          <div class="flex flex-col gap-1">
            <span>{{ touchedText }}</span>
            <span v-if="preview.locks.length === 0">{{ t('huvela.time_off.absences.preview.no_locks') }}</span>
            <span
              v-for="lock in preview.locks"
              :key="lock.lockId"
            >
              {{ t('huvela.time_off.absences.preview.lock', { owner: lock.owner, from: format.date(lock.from), to: format.date(lock.to) }) }}
            </span>
            <span v-if="preview.needsBackdate && !preview.allowed">{{ t('huvela.time_off.absences.preview.needs_backdate') }}</span>
          </div>
        </template>
      </UAlert>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
