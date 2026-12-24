<script setup lang="ts">
/**
 * Reports a Recognition to the moderators: a reason and an optional note. The moderators decide
 * within 72 hours and never learn who reported it.
 */
import { computed, ref, watch } from 'vue';
import { useRecognitionCommands } from './queries';
import { REPORT_REASONS, type ReportReason } from './types';

const props = defineProps<{ recognitionId: string }>();
const emit = defineEmits<{ reported: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const toast = useToast();
const formId = computed(() => `recognition-report-${props.recognitionId}`);
const reason = ref<(typeof REPORT_REASONS)[number]>('offensive');
const note = ref('');
const formError = ref<string | null>(null);
const commands = useRecognitionCommands(() => props.recognitionId);
const reasons = computed(() => REPORT_REASONS.map(value => ({ value, label: t(`huvela.recognition.report.reasons.${value}`) })));

watch(open, (opened) => {
  if (!opened) return;
  reason.value = 'offensive';
  note.value = '';
  formError.value = null;
});

async function onSubmit() {
  const done = await commands.report.run({ reason: (REPORT_REASONS.find(item => item === reason.value) ?? 'other') satisfies ReportReason, note: note.value.trim() || null });
  if (!done) {
    formError.value = commands.report.message ?? null;
    return;
  }
  open.value = false;
  toast.add({ title: t('huvela.recognition.report.done'), color: 'success', icon: 'i-lucide-check' });
  emit('reported');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recognition.report.title')"
    :form-id="formId"
    :submit-label="t('huvela.recognition.report.submit')"
    :loading="commands.report.pending"
    :dirty="note.trim().length > 0"
  >
    <template #intro>
      {{ t('huvela.recognition.report.intro') }}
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
      <UFormField
        name="reason"
        :label="t('huvela.recognition.report.reason')"
        required
      >
        <URadioGroup
          v-model="reason"
          :items="reasons"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.recognition.report.note')"
      >
        <UTextarea
          v-model="note"
          class="w-full"
          :maxlength="500"
        />
      </UFormField>
    </form>
  </ImansFormSlideover>
</template>
