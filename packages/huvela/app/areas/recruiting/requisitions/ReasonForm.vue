<script setup lang="ts">
/**
 * Asks for the reason of an action that needs one (cancelling or freezing a requisition, pausing,
 * closing or cancelling an Opening) and runs it. The parent gives the copy and the run; the form
 * shows the refusal, translated, when the server refuses.
 */
import { ref, watch } from 'vue';

const props = defineProps<{
  title: string;
  intro: string;
  submitLabel: string;
  /** Runs the action; answers the translated refusal, or `null` when it succeeded. */
  run: (reason: string) => Promise<string | null>;
}>();
const emit = defineEmits<{ done: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = `recruiting-reason-form-${useId()}`;
const reason = ref('');
const pending = ref(false);
const formError = ref<string | null>(null);

watch(open, (opened) => {
  if (!opened) return;
  reason.value = '';
  formError.value = null;
});

async function onSubmit() {
  pending.value = true;
  formError.value = await props.run(reason.value.trim());
  pending.value = false;
  if (formError.value !== null) return;
  open.value = false;
  emit('done');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="formId"
    :submit-label="submitLabel"
    :loading="pending"
    :dirty="reason.trim() !== ''"
  >
    <template #intro>
      {{ intro }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="reason"
        :label="t('huvela.recruiting.requisitions.fields.reason')"
        required
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
