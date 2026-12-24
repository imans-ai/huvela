<script setup lang="ts">
/**
 * Opens a Payroll Run in a slideover: the Legal Entity, its Pay Schedule, a day of the period and
 * the Run Kind, among those the pack registers with a population. It has no field for the
 * relationship an Individual Run names.
 */
import { computed, reactive, watch } from 'vue';
import { z } from 'zod';
import { useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { usePaySchedules } from '../../pay';
import { PAYROLL_API, useRunKinds } from './queries';
import type { RunRow } from './types';

const emit = defineEmits<{ opened: [run: RunRow] }>();
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();

interface OpenState {
  legalEntityId: string;
  payScheduleId: string;
  periodDate: string;
  runKind: string;
}

const schema = z.object({
  legalEntityId: z.string().min(1),
  payScheduleId: z.string().min(1),
  periodDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  runKind: z.string().min(1),
});

const state = reactive<OpenState>({ legalEntityId: '', payScheduleId: '', periodDate: new Date().toISOString().slice(0, 10), runKind: 'regular' });
const schedules = usePaySchedules(() => state.legalEntityId || null);
const kinds = useRunKinds(() => state.legalEntityId);
const scheduleItems = computed(() => (schedules.data ?? []).map(item => ({ value: item.id, label: item.name })));
const kindItems = computed(() => (kinds.data ?? []).filter(item => item.population).map(item => ({ value: item.code, label: t(item.labelKey) })));
const command = useHuvelaCommand<OpenState, RunRow>('POST', `${PAYROLL_API}/runs`);
let idempotencyKey = '';

watch(open, (opened) => {
  if (opened) idempotencyKey = `payroll:${globalThis.crypto.randomUUID()}`;
});

watch(() => state.legalEntityId, () => {
  state.payScheduleId = '';
});

async function onSubmit() {
  const created = await command.run({ ...state }, { idempotencyKey });
  if (!created) return;
  open.value = false;
  emit('opened', created);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.payroll.runs.open.title')"
    form-id="payroll-open-run"
    :submit-label="t('huvela.payroll.runs.open.submit')"
    :loading="command.pending"
    :dirty="state.legalEntityId !== ''"
  >
    <template #intro>
      {{ t('huvela.payroll.runs.open.intro') }}
    </template>
    <UForm
      id="payroll-open-run"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <StructurePicker
        v-model="state.legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.payroll.fields.legal_entity')"
        required
      />
      <UFormField
        name="payScheduleId"
        :label="t('huvela.payroll.fields.pay_schedule')"
        required
      >
        <USelect
          v-model="state.payScheduleId"
          class="w-full"
          :items="scheduleItems"
          :disabled="!state.legalEntityId"
        />
      </UFormField>
      <UFormField
        name="periodDate"
        :label="t('huvela.payroll.fields.period_date')"
        :description="t('huvela.payroll.fields.period_date_help')"
        required
      >
        <UInput
          v-model="state.periodDate"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        name="runKind"
        :label="t('huvela.payroll.fields.run_kind')"
        :description="state.runKind.startsWith('thirteenth_') ? t('huvela.payroll.run_windows.thirteenth') : undefined"
        required
      >
        <USelect
          v-model="state.runKind"
          class="w-full"
          :items="kindItems"
          :disabled="!state.legalEntityId"
        />
      </UFormField>
      <ImansFormError :message="command.message ?? ''" />
    </UForm>
  </ImansFormSlideover>
</template>
