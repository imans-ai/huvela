<script setup lang="ts">
/**
 * Withdraws a Collective Adjustment before it applies, in a slideover with the reason; a case
 * deciding it is cancelled. Base pay is left as it is.
 */
import { watch } from 'vue';
import { showRowFailure } from './failure';
import { useWithdrawAdjustment } from './queries';
import { withdrawSchema } from './types';

const props = defineProps<{ adjustmentId: string; version: number; title: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const command = useWithdrawAdjustment(() => props.adjustmentId);
const form = useImansForm(withdrawSchema, { reason: '' });

watch(open, (opened) => {
  if (opened) form.reset({ reason: '' });
});

async function onSubmit() {
  const saved = await command.run({ reason: form.state.reason.trim() }, { expectedVersion: props.version });
  if (!saved) {
    showRowFailure(form, command, Object.keys(form.state));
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
    :title="t('huvela.pay.adjustments.withdraw.title')"
    :form-id="form.id"
    :submit-label="t('huvela.pay.adjustments.withdraw.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.pay.adjustments.withdraw.intro', { title }) }}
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
        :label="t('huvela.pay.adjustments.withdraw.reason')"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="3"
          maxlength="500"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
