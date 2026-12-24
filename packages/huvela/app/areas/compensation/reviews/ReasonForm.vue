<script setup lang="ts">
/**
 * One action of the review page that asks a reason (or a note) in a slideover and posts it with
 * whatever else the action needs: cancelling the review, keeping or excluding a stale row,
 * resolving a reconciliation item, rebudgeting a pool (with the new amount). The audit trail keeps
 * the reason.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useHuvelaCommand } from '../../../kernel/screens';

const props = withDefaults(defineProps<{
  title: string;
  intro?: string;
  submitLabel: string;
  /** The route the action posts to. */
  path: string;
  /** What else the action sends. */
  body?: Record<string, unknown>;
  /** The key the text is sent under. */
  field?: 'reason' | 'note';
  /** Also ask an amount, sent as `authorised` (a rebudget). */
  amount?: string | null;
  amountField?: 'authorised' | 'absoluteAmount';
  expectedVersion?: number | null;
}>(), {
  intro: undefined,
  body: () => ({}),
  field: 'reason',
  amount: null,
  amountField: 'authorised',
  expectedVersion: null,
});
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const schema = z.object({ text: z.string().trim().min(1).max(1000), amount: z.string().regex(/^(\d+(\.\d{1,2})?)?$/) });
const form = useImansForm(schema, { text: '', amount: props.amount ?? '' });

watch(open, (opened) => {
  if (opened) form.reset({ text: '', amount: props.amount ?? '' });
});

const command = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => props.path);
const pending = computed(() => command.pending);

async function onSubmit() {
  const input: Record<string, unknown> = { ...props.body, [props.field]: form.state.text.trim() };
  if (props.amount !== null) input[props.amountField] = form.state.amount.trim();
  const saved = await command.run(input, props.expectedVersion === null ? {} : { expectedVersion: props.expectedVersion });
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
    :title="title"
    :form-id="form.id"
    :submit-label="submitLabel"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template
      v-if="intro"
      #intro
    >
      {{ intro }}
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
        v-if="amount !== null"
        name="amount"
        :label="t(amountField === 'absoluteAmount' ? 'huvela.compensation.reviews.features.absolute_pay' : 'huvela.compensation.reviews.actions.amount')"
        required
      >
        <UInput
          v-model="form.state.amount"
          inputmode="decimal"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="text"
        :label="field === 'note' ? t('huvela.compensation.reviews.actions.note') : t('huvela.compensation.reviews.actions.reason')"
        :description="t('huvela.compensation.reviews.actions.no_sensitive')"
        required
      >
        <UTextarea
          v-model="form.state.text"
          class="w-full"
          :rows="3"
          maxlength="1000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
