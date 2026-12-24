<script setup lang="ts">
/**
 * A slideover that asks for one reason (or note) and runs a command with it: waivers, refusals,
 * cancellations, withholding, dismissals. The caller gives the copy and the call.
 */
import { computed, reactive, watch } from 'vue';
import { z } from 'zod';

const props = withDefaults(defineProps<{ title: string; intro: string; label: string; submitLabel: string; minLength?: number; submit: (reason: string) => Promise<string | null> }>(), { minLength: 5 });
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();
const state = reactive({ reason: '', error: '', pending: false });
const formId = `reason-${Math.random().toString(36).slice(2)}`;
const schema = computed(() => z.object({ reason: z.string().trim().min(props.minLength, t('huvela.payroll.fields.reason_short')) }));

watch(open, (opened) => {
  if (opened) Object.assign(state, { reason: '', error: '', pending: false });
});

async function onSubmit() {
  state.pending = true;
  const failure = await props.submit(state.reason.trim());
  state.pending = false;
  if (failure) {
    state.error = failure;
    return;
  }
  open.value = false;
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="formId"
    :submit-label="submitLabel"
    :loading="state.pending"
    :dirty="state.reason !== ''"
  >
    <template #intro>
      {{ intro }}
    </template>
    <UForm
      :id="formId"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="reason"
        :label="label"
        required
      >
        <UTextarea
          v-model="state.reason"
          class="w-full"
          :rows="4"
          maxlength="2000"
        />
      </UFormField>
      <ImansFormError :message="state.error" />
    </UForm>
  </ImansFormSlideover>
</template>
