<script setup lang="ts">
/**
 * Cancels a Journey with a reason: its open Tasks are cancelled, each started Journey Action is
 * asked to reverse, and what needs a person (a delivered item, a done manual Task) becomes a
 * reversal Task for HR; the Journey is cancelled once those are closed. Acceptances and Documents
 * stay.
 */
import { watch } from 'vue';
import { z } from 'zod';
import { useJourneyCommands } from './queries';
import type { JourneyView } from './types';

const props = defineProps<{ journey: JourneyView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useJourneyCommands();
const schema = z.object({ reason: z.string().trim().min(1).max(500) });
const form = useImansForm(schema, { reason: '' });

watch(open, (opened) => {
  if (opened) form.reset({ reason: '' });
});

async function onSubmit(): Promise<void> {
  const saved = await commands.cancel.run({ journeyId: props.journey.id, reason: form.state.reason }, { expectedVersion: props.journey.version });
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
    :title="t('huvela.journeys.engine.cancel.title')"
    :form-id="form.id"
    :submit-label="t('huvela.journeys.engine.cancel.submit')"
    :loading="commands.cancel.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.journeys.engine.cancel.intro') }}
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
        :label="t('huvela.journeys.engine.fields.reason')"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
