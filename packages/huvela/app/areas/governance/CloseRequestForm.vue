<script setup lang="ts">
/**
 * Closes a data-subject request with its outcome and the answer given to the person, in a
 * slideover. An access or portability request is fulfilled only after its export.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../kernel/screens';
import { type CloseState, closeSchema } from './forms';
import { REQUEST_OUTCOMES, type RequestRow } from './types';

const props = defineProps<{ request: RequestRow }>();
const emit = defineEmits<{ saved: [request: RequestRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const empty = (): CloseState => ({ outcome: 'fulfilled', answer: '' });
const form = useImansForm(closeSchema, empty());

watch(open, (opened) => {
  if (opened) form.reset(empty());
});

const outcomeItems = computed(() => REQUEST_OUTCOMES.map(outcome => ({ value: outcome, label: t(`huvela.governance.outcomes.${outcome}`) })));
const command = useHuvelaCommand<CloseState, RequestRow>('POST', () => `/api/huvela/ui/governance/requests/${props.request.id}/close`);

async function onSubmit() {
  const saved = await command.run({ outcome: form.state.outcome, answer: form.state.answer.trim() }, { expectedVersion: props.request.version });
  if (!saved) {
    form.clearErrors();
    if (command.fields.includes('answer')) form.setServerErrors({ answer: command.message ?? '' });
    else form.formError.value = command.message ?? '';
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
    :title="t('huvela.governance.requests.close.title', { protocol: request.protocol })"
    :form-id="form.id"
    :submit-label="t('huvela.governance.requests.close.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.governance.requests.close.intro') }}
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
        name="outcome"
        :label="t('huvela.governance.fields.outcome')"
        required
      >
        <USelect
          v-model="form.state.outcome"
          class="w-full"
          :items="outcomeItems"
        />
      </UFormField>
      <UFormField
        name="answer"
        :label="t('huvela.governance.fields.answer')"
        :description="t('huvela.governance.fields.answer_help')"
        required
      >
        <UTextarea
          v-model="form.state.answer"
          class="w-full"
          :rows="6"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
