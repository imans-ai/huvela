<script setup lang="ts">
/**
 * Closes an Obligation by hand in a slideover, always with a reason: it does not apply (before
 * anything was delivered), it is waived (an Organization-defined one only), or, for one delivered
 * before its trigger was reversed, it is kept or lapses.
 */
import { computed, watch } from 'vue';
import { useObligationCommands } from './queries';
import { type Closure, type ClosureFormState, type ObligationChange, type ObligationRow, closureFormSchema, obligationTitle } from './types';

const props = defineProps<{ obligation: ObligationRow | null; closure: Closure }>();
const emit = defineEmits<{ saved: [change: ObligationChange] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const initial = (): ClosureFormState => ({ reason: '' });
const form = useImansForm(closureFormSchema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const commands = useObligationCommands(() => props.obligation?.id ?? '');
const command = computed(() => {
  if (props.closure === 'not_applicable') return commands.notApplicable;
  if (props.closure === 'waive') return commands.waive;
  return commands.decide;
});

async function onSubmit() {
  if (!props.obligation) return;
  const options = { expectedVersion: props.obligation.version };
  const reason = form.state.reason.trim();
  let saved: ObligationChange | undefined;
  if (props.closure === 'keep' || props.closure === 'lapse') saved = await commands.decide.run({ decision: props.closure, reason }, options);
  else if (props.closure === 'waive') saved = await commands.waive.run({ reason }, options);
  else saved = await commands.notApplicable.run({ reason }, options);
  if (!saved) {
    const message = command.value.message ?? '';
    form.clearErrors();
    if (command.value.fields.includes('reason')) form.setServerErrors({ reason: message });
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
    :title="t(`huvela.obligations.register.closure.${closure}.title`)"
    :form-id="form.id"
    :submit-label="t(`huvela.obligations.register.closure.${closure}.save`)"
    :loading="command.pending"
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
      <p class="text-sm text-muted">
        {{ t(`huvela.obligations.register.closure.${closure}.description`) }}
      </p>
      <UFormField
        name="reason"
        :label="t('huvela.obligations.register.closure.reason')"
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
