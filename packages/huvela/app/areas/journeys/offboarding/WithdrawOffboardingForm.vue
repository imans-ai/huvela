<script setup lang="ts">
/**
 * Withdraws an Offboarding Case: before the Communication the termination's draft, request or
 * authority is withdrawn and the Journey cancelled; after it, a future termination is cancelled (a
 * withdrawn resignation, an accepted reconsideration). The reason is required.
 */
import { watch } from 'vue';
import { z } from 'zod';
import { useOffboardingCommands } from './queries';

const props = defineProps<{ caseId: string; version: number; communicated: boolean }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useOffboardingCommands();
const KEY = 'huvela.journeys.offboarding.withdraw';
const schema = z.object({ reason: z.string().trim().min(1).max(1000) });
const form = useImansForm(schema, { reason: '' });

watch(open, (opened) => {
  if (opened) form.reset({ reason: '' });
});

async function onSubmit(): Promise<void> {
  const saved = await commands.withdraw.run({ caseId: props.caseId, reason: form.state.reason.trim() }, { expectedVersion: props.version });
  if (!saved) {
    form.formError.value = commands.withdraw.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.title`)"
    :form-id="form.id"
    :submit-label="t(`${KEY}.submit`)"
    :loading="commands.withdraw.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(communicated ? `${KEY}.intro_after` : `${KEY}.intro`) }}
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
        name="reason"
        :label="t(`${KEY}.reason`)"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="4"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
