<script setup lang="ts">
/**
 * Reports a Feedback to the moderators: a reason and an optional note. Only this item opens to
 * them; the reporter and the author are told what they decided.
 */
import { computed, ref, watch } from 'vue';
import { useFeedbackCommands } from './queries';
import { NOTE_MAX, REPORT_REASONS, type ReportReason } from './types';

const props = defineProps<{ feedbackId: string }>();
const emit = defineEmits<{ reported: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const toast = useToast();
const formId = computed(() => `feedback-report-${props.feedbackId}`);
const reason = ref<(typeof REPORT_REASONS)[number]>('abusive');
const note = ref('');
const formError = ref<string | null>(null);
const commands = useFeedbackCommands(() => props.feedbackId);
const reasons = computed(() => REPORT_REASONS.map(value => ({ value, label: t(`huvela.performance.feedback.report.reasons.${value}`) })));

watch(open, (opened) => {
  if (!opened) return;
  reason.value = 'abusive';
  note.value = '';
  formError.value = null;
});

async function onSubmit() {
  const chosen: ReportReason = REPORT_REASONS.find(item => item === reason.value) ?? 'other';
  const done = await commands.report.run({ reason: chosen, note: note.value.trim() || null });
  if (!done) {
    formError.value = commands.report.message ?? null;
    return;
  }
  open.value = false;
  toast.add({ title: t('huvela.performance.feedback.report.done'), color: 'success', icon: 'i-lucide-check' });
  emit('reported');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.performance.feedback.report.title')"
    :form-id="formId"
    :submit-label="t('huvela.performance.feedback.report.submit')"
    :loading="commands.report.pending"
    :dirty="note.trim().length > 0"
  >
    <template #intro>
      {{ t('huvela.performance.feedback.report.intro') }}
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
        :label="t('huvela.performance.feedback.report.reason')"
        required
      >
        <URadioGroup
          v-model="reason"
          :items="reasons"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.performance.feedback.report.note')"
      >
        <UTextarea
          v-model="note"
          class="w-full"
          :maxlength="NOTE_MAX"
        />
      </UFormField>
    </form>
  </ImansFormSlideover>
</template>
