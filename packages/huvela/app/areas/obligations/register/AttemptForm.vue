<script setup lang="ts">
/**
 * Records a delivery of an Obligation in a slideover, on the pattern of the structure module's
 * `LegalEntityForm`: the deliverer's word, or the counterparty's receipt with its reference, the day
 * it was delivered and, when the processor delivered, on whose behalf. The form says what the
 * definition asks for, so a delivery on someone's word is not taken for the receipt.
 */
import { computed, watch } from 'vue';
import { useObligationCommands } from './queries';
import { type ObligationChange, type ObligationRow, attemptFormInput, attemptFormSchema, attemptFormState, obligationTitle } from './types';

const props = defineProps<{ obligation: ObligationRow | null; today: string }>();
const emit = defineEmits<{ saved: [change: ObligationChange] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const form = useImansForm(attemptFormSchema, attemptFormState(props.today));

watch(open, (opened) => {
  if (!opened) return;
  form.reset({ ...attemptFormState(props.today), level: props.obligation?.completion === 'receipt' ? 'receipt' : 'claimed' });
});

const commands = useObligationCommands(() => props.obligation?.id ?? '');
const levelItems = computed(() => [
  { value: 'claimed', label: t('huvela.obligations.register.attempt.levels.claimed'), description: t('huvela.obligations.register.attempt.levels.claimed_help') },
  { value: 'receipt', label: t('huvela.obligations.register.attempt.levels.receipt'), description: t('huvela.obligations.register.attempt.levels.receipt_help') },
]);
const asks = computed(() => (props.obligation ? t(`huvela.obligations.register.completion.${props.obligation.completion}`) : ''));

async function onSubmit() {
  if (!props.obligation) return;
  const saved = await commands.recordAttempt.run(attemptFormInput(form.state), { expectedVersion: props.obligation.version });
  if (!saved) {
    const message = commands.recordAttempt.message ?? '';
    const named = commands.recordAttempt.fields.filter(field => field in form.state);
    form.clearErrors();
    if (named.length > 0) form.setServerErrors(Object.fromEntries(named.map(field => [field, message])));
    else form.formError.value = message;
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
    :title="t('huvela.obligations.register.attempt.title')"
    :form-id="form.id"
    :submit-label="t('huvela.obligations.register.attempt.save')"
    :loading="commands.recordAttempt.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ obligation ? obligationTitle(obligation, t) : '' }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UAlert
        color="neutral"
        variant="subtle"
        icon="i-lucide-info"
        :title="t('huvela.obligations.register.attempt.asks', { evidence: asks })"
      />
      <UFormField
        name="level"
        :label="t('huvela.obligations.register.attempt.level')"
        required
      >
        <URadioGroup
          v-model="form.state.level"
          :items="levelItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.level === 'receipt'"
        name="receipt"
        :label="t('huvela.obligations.register.attempt.receipt')"
        :description="t('huvela.obligations.register.attempt.receipt_help')"
        required
      >
        <UInput
          v-model="form.state.receipt"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="deliveredOn"
        :label="t('huvela.obligations.register.attempt.delivered_on')"
        required
      >
        <UInput
          v-model="form.state.deliveredOn"
          type="date"
          :max="today"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="obligation?.deliverer === 'processor'"
        name="onBehalfOf"
        :label="t('huvela.obligations.register.attempt.on_behalf_of')"
        :description="t('huvela.obligations.register.attempt.on_behalf_of_help')"
      >
        <UInput
          v-model="form.state.onBehalfOf"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.obligations.register.attempt.note')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
