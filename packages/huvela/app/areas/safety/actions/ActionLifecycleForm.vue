<script setup lang="ts">
import { useHuvelaCommand } from '../../../kernel/screens';
import { references } from './forms';

const props = defineProps<{ row: { id: string; version: number; state: string; dueOn: string } }>();
const emit = defineEmits<{ saved: []; partial: [] }>();
const { t } = useI18n();
const key = 'huvela.safetyActions';
const open = ref(false);
const mode = ref<'reschedule' | 'complete' | 'verify' | 'cancel'>('complete');
const dueOn = ref('');
const reason = ref('');
const evidence = ref('');
const result = ref('effective');
const command = useHuvelaCommand<Record<string, unknown>, { id: string; followUpSuggested?: boolean }>('POST', () => `/api/huvela/ui/safety/action-${mode.value}`);

function begin(action: typeof mode.value) {
  mode.value = action;
  dueOn.value = action === 'reschedule' ? props.row.dueOn : '';
  reason.value = '';
  evidence.value = '';
  result.value = 'effective';
  open.value = true;
}

async function submit() {
  const values = mode.value === 'verify'
    ? { result: result.value, successorDueOn: result.value === 'ineffective' ? dueOn.value : undefined }
    : mode.value === 'complete'
      ? { evidence: references(evidence.value) }
      : mode.value === 'reschedule' ? { dueOn: dueOn.value, reason: reason.value || undefined } : { reason: reason.value };
  const saved = await command.run({ id: props.row.id, ...values }, { expectedVersion: props.row.version });
  if (saved) {
    open.value = false;
    if (saved.followUpSuggested) emit('partial');
    emit('saved');
  }
}
</script>

<template>
  <div class="flex flex-wrap gap-2">
    <template v-if="row.state === 'open'">
      <UButton
        :label="t(`${key}.lifecycle.complete`)"
        @click="begin('complete')"
      />
      <UButton
        variant="outline"
        :label="t(`${key}.lifecycle.reschedule`)"
        @click="begin('reschedule')"
      />
      <UButton
        variant="outline"
        :label="t(`${key}.lifecycle.cancel`)"
        @click="begin('cancel')"
      />
    </template>
    <UButton
      v-else-if="row.state === 'done'"
      :label="t(`${key}.lifecycle.verify`)"
      @click="begin('verify')"
    />
    <ImansFormSlideover
      v-model:open="open"
      :form-id="`huvela-safety-action-${row.id}`"
      :title="t(`${key}.lifecycle.${mode}`)"
      :submit-label="t(`${key}.save`)"
      :loading="command.pending"
    >
      <form
        :id="`huvela-safety-action-${row.id}`"
        class="grid gap-4"
        @submit.prevent="submit"
      >
        <UFormField
          v-if="mode === 'verify'"
          :label="t(`${key}.verificationResult`)"
        >
          <USelect
            v-model="result"
            :items="['effective', 'partial', 'ineffective'].map(value => ({ value, label: t(`${key}.verification.${value}`) }))"
            class="w-full"
          />
        </UFormField>
        <p v-if="mode === 'verify' && result !== 'effective'">
          {{ t(`${key}.verificationEffect.${result}`) }}
        </p>
        <UFormField
          v-if="mode === 'reschedule' || (mode === 'verify' && result === 'ineffective')"
          :label="t(`${key}.dueOn`)"
        >
          <UInput
            v-model="dueOn"
            type="date"
            required
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="mode === 'cancel' || mode === 'reschedule'"
          :label="t(`${key}.reason`)"
        >
          <UTextarea
            v-model="reason"
            :required="mode === 'cancel'"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="mode === 'complete'"
          :label="t(`${key}.evidence`)"
        >
          <UTextarea
            v-model="evidence"
            class="w-full"
          />
        </UFormField>
        <ImansFormError :message="command.message" />
      </form>
    </ImansFormSlideover>
  </div>
</template>
