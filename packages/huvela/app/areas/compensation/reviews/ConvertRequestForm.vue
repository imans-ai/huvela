<script setup lang="ts">
/**
 * Turns a Pay-review Request into an Off-cycle Pay Change draft, in a slideover: the date and the
 * new monthly base pay, with a justification. The draft is then reviewed against the range and sent
 * to its route from the pay changes page.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useHuvelaCommand } from '../../../kernel/screens';
import type { PayReviewRequestView } from './model';

const props = defineProps<{ request: PayReviewRequestView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const schema = z.object({
  effectiveDate: z.string().min(10),
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/),
  justification: z.string().trim().min(1).max(2000),
});
const initial = () => ({ effectiveDate: props.request.desiredDate ?? new Date().toISOString().slice(0, 10), amount: '', justification: props.request.justification ?? '' });
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const command = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => `/api/huvela/ui/compensation/pay-review-requests/${props.request.id}/decide`);
const pending = computed(() => command.pending);

async function onSubmit() {
  const saved = await command.run({
    decision: 'convert',
    effectiveDate: form.state.effectiveDate,
    basePay: { amount: form.state.amount.trim(), payUnit: 'monthly' },
    justification: form.state.justification.trim(),
  }, { expectedVersion: props.request.version });
  if (!saved) {
    form.formError.value = command.message ?? '';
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
    :title="t('huvela.compensation.reviews.requests.convert_title', { name: request.name })"
    :form-id="form.id"
    :submit-label="t('huvela.compensation.reviews.requests.convert')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="effectiveDate"
        :label="t('huvela.compensation.reviews.requests.effective_date')"
        required
      >
        <UInput
          v-model="form.state.effectiveDate"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="amount"
        :label="t('huvela.compensation.reviews.requests.amount')"
        required
      >
        <UInput
          v-model="form.state.amount"
          inputmode="decimal"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="justification"
        :label="t('huvela.compensation.reviews.worksheet.justification')"
        :description="t('huvela.compensation.reviews.actions.no_sensitive')"
        required
      >
        <UTextarea
          v-model="form.state.justification"
          class="w-full"
          :rows="3"
          maxlength="2000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
