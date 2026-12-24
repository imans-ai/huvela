<script setup lang="ts">
/**
 * The author's one appeal against a removal: why it should come back. Someone who did not remove
 * it, did not report it and is not in the author's or a reporter's line decides.
 */
import { ref, watch } from 'vue';
import { useAppeal } from './queries';

const props = defineProps<{ caseId: string; version: number; reason: string | null }>();
const emit = defineEmits<{ appealed: [] }>();
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();
const formId = 'intranet-appeal-form';
const appeal = useAppeal(() => props.caseId);
const text = ref('');
const formError = ref<string | null>(null);

watch(open, (opened) => {
  if (opened) {
    text.value = '';
    formError.value = null;
  }
});

async function onSubmit() {
  formError.value = null;
  const done = await appeal.run({ text: text.value }, { expectedVersion: props.version });
  if (!done) {
    formError.value = appeal.message ?? null;
    return;
  }
  open.value = false;
  emit('appealed');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.intranet.moderation.appeal.title')"
    :form-id="formId"
    :submit-label="t('huvela.intranet.moderation.appeal.submit')"
    :loading="appeal.pending"
    :dirty="text.trim() !== ''"
  >
    <template #intro>
      {{ t('huvela.intranet.moderation.appeal.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <ImansFormError
        v-if="formError"
        :message="formError"
      />
      <p
        v-if="reason"
        class="text-sm"
      >
        {{ t('huvela.intranet.moderation.appeal.removed_for', { reason }) }}
      </p>
      <UFormField
        name="text"
        :label="t('huvela.intranet.moderation.appeal.text')"
        required
      >
        <UTextarea
          v-model="text"
          class="w-full"
          :maxlength="1000"
          :rows="4"
        />
      </UFormField>
    </form>
  </ImansFormSlideover>
</template>
