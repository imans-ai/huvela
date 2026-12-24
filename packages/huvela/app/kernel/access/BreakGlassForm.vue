<script setup lang="ts">
/**
 * Opens break-glass: a short Grant to oneself over everyone, with the administrator profile, for a
 * reason reviewers are told about at once. It never reaches clinical health or whistleblowing
 * identity.
 */
import { useHuvelaCommand } from '../screens';
import { newIdempotencyKey, showFailure } from './failure';
import { type BreakGlassState, type GrantRow, breakGlassSchema } from './forms';

const emit = defineEmits<{ opened: [grant: GrantRow] }>();

const { t } = useI18n();
const empty = (): BreakGlassState => ({ reason: '', hours: 4 });
const form = useImansForm(breakGlassSchema, empty());
let idempotencyKey = newIdempotencyKey();
const command = useHuvelaCommand<BreakGlassState, GrantRow>('POST', '/api/huvela/ui/access/break-glass');

async function onSubmit() {
  const opened = await command.run({ reason: form.state.reason.trim(), hours: form.state.hours }, { idempotencyKey });
  if (!opened) {
    showFailure(form, command, Object.keys(form.state));
    return;
  }
  form.reset(empty());
  idempotencyKey = newIdempotencyKey();
  emit('opened', opened);
}
</script>

<template>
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
      :label="t('huvela.access.fields.break_glass_reason')"
      :description="t('huvela.access.fields.break_glass_reason_help')"
      required
    >
      <UTextarea
        v-model="form.state.reason"
        class="w-full"
      />
    </UFormField>
    <UFormField
      name="hours"
      :label="t('huvela.access.fields.hours')"
      :description="t('huvela.access.fields.hours_help')"
    >
      <UInputNumber
        v-model="form.state.hours"
        :min="1"
        :max="8"
      />
    </UFormField>
    <ImansFormError :message="form.formError.value" />
    <div>
      <UButton
        type="submit"
        :label="t('huvela.access.break_glass.submit')"
        icon="i-lucide-siren"
        color="error"
        :loading="command.pending"
      />
    </div>
  </UForm>
</template>
