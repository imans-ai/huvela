<script setup lang="ts">
/**
 * Asks for a reason before an action that keeps one (lifting a Legal Hold, approving a disposal
 * batch, withdrawing a consent), in a slideover. The page passes the action: it receives the reason
 * and answers the failure's message, or `null` when it succeeded.
 */
import { watch } from 'vue';
import { type ReasonState, reasonSchema } from './forms';

const props = defineProps<{
  title: string;
  intro: string;
  submitLabel: string;
  /** The reason may not be blank. */
  required?: boolean;
  action: (reason: string) => Promise<string | null>;
}>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const form = useImansForm(reasonSchema, { reason: '' } as ReasonState);
let pending = false;

watch(open, (opened) => {
  if (opened) form.reset({ reason: '' });
});

async function onSubmit() {
  if (pending) return;
  form.clearErrors();
  const reason = form.state.reason.trim();
  if (props.required && reason === '') {
    form.setServerErrors({ reason: t('huvela.governance.errors.reason_required') });
    return;
  }
  pending = true;
  try {
    const failure = await props.action(reason);
    if (failure) {
      form.formError.value = failure;
      return;
    }
    form.markSaved();
    open.value = false;
  }
  finally {
    pending = false;
  }
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="form.id"
    :submit-label="submitLabel"
    :dirty="form.isDirty.value"
  >
    <template #intro>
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
        name="reason"
        :label="t('huvela.governance.fields.reason')"
        :hint="required ? undefined : t('huvela.governance.fields.optional')"
        :required="required"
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
