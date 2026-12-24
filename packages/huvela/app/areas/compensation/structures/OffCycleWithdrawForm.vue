<script setup lang="ts">
/**
 * Withdraws a draft or pending Off-cycle Pay Change in a slideover, with the reason the audit trail
 * keeps; a pending change's Approval Case is cancelled with it.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { type OffCycleChangeView, withdrawSchema } from './model';

const props = defineProps<{ change: OffCycleChangeView }>();
const emit = defineEmits<{ saved: [change: OffCycleChangeView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const form = useImansForm(withdrawSchema, { reason: '' });

watch(open, (opened) => {
  if (opened) form.reset({ reason: '' });
});

const withdraw = useHuvelaCommand<{ reason: string }, OffCycleChangeView>('POST', () => `/api/huvela/ui/compensation/pay-changes/${props.change.id}/withdraw`);
const pending = computed(() => withdraw.pending);

async function onSubmit() {
  const saved = await withdraw.run({ reason: form.state.reason.trim() }, { expectedVersion: props.change.version });
  if (!saved) {
    form.formError.value = withdraw.message ?? '';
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
    :title="t('huvela.compensation.structures.off_cycle.withdraw_title', { name: change.name })"
    :form-id="form.id"
    :submit-label="t('huvela.compensation.structures.off_cycle.withdraw')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.compensation.structures.off_cycle.withdraw_intro') }}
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
        :label="t('huvela.compensation.structures.off_cycle.withdraw_reason')"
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
