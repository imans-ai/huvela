<script setup lang="ts">
/**
 * Cancels a Hiring Case before formalization: the reason is required. The draft relationship is
 * cancelled in the people area (so whoever listens, recruiting among them, is told), the kit's
 * documents become void and signed copies stay. A formalized hire is not cancelled here: a no-show
 * is the people area's cancellation within its window, or an Offboarding Case.
 */
import { watch } from 'vue';
import { z } from 'zod';
import { useHiringCommands } from './queries';

const props = defineProps<{ caseId: string; version: number }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useHiringCommands();
const schema = z.object({ reason: z.string().trim().min(1).max(1000) });
const form = useImansForm(schema, { reason: '' });

watch(open, (opened) => {
  if (opened) form.reset({ reason: '' });
});

async function onSubmit(): Promise<void> {
  const saved = await commands.cancel.run({ caseId: props.caseId, reason: form.state.reason.trim() }, { expectedVersion: props.version });
  if (!saved) {
    form.formError.value = commands.cancel.message ?? null;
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
    :title="t('huvela.journeys.hiring.cancel.title')"
    :form-id="form.id"
    :submit-label="t('huvela.journeys.hiring.cancel.submit')"
    :loading="commands.cancel.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.journeys.hiring.cancel.intro') }}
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
        :label="t('huvela.journeys.hiring.cancel.reason')"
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
