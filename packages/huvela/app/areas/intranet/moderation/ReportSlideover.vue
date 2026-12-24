<script setup lang="ts">
/**
 * A Content Report (pt-br "sinalização"): the reason from the list, a note, and Send. It is not the
 * ethics channel: a report of harassment or discrimination says so, names the channel and that it
 * can be used anonymously, and asks whether the reporter's identity may go with the case if
 * moderation hands it over. The author never sees who reported. After sending, the reporter is told
 * whether the item was hidden pending review.
 */
import { computed, ref, watch } from 'vue';
import { useReport } from './queries';
import { REPORT_REASONS, type ReportReason, type ReportResult, type ReportTarget } from './types';

const props = defineProps<{ target: ReportTarget | null; initialReason?: ReportReason }>();
const emit = defineEmits<{ reported: [result: ReportResult] }>();
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();
const formId = 'intranet-report-form';
const report = useReport();
const reason = ref<ReportReason | undefined>(undefined);
const note = ref('');
const share = ref(false);
const formError = ref<string | null>(null);
const result = ref<ReportResult | null>(null);

watch(open, (opened) => {
  if (!opened) return;
  reason.value = props.initialReason;
  note.value = '';
  share.value = false;
  formError.value = null;
  result.value = null;
}, { immediate: true });

const reasonItems = computed(() => REPORT_REASONS.map(value => ({
  value,
  label: t(`huvela.intranet.moderation.reasons.${value}`),
  description: value === 'my_image' && props.target?.kind === 'attachment'
    ? t('huvela.intranet.publications.image_policy.object_help')
    : t(`huvela.intranet.moderation.reason_help.${value}`),
})));
const harassment = computed(() => reason.value === 'harassment');

async function onSubmit() {
  formError.value = null;
  if (!props.target || reason.value === undefined) {
    formError.value = t('huvela.intranet.moderation.report.reason_required');
    return;
  }
  const done = await report.run({ target: props.target, reason: reason.value, note: note.value.trim() || null, shareWithEthics: harassment.value && share.value });
  if (!done) {
    formError.value = report.message ?? null;
    return;
  }
  result.value = done;
  emit('reported', done);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.intranet.moderation.report.title')"
    :form-id="formId"
    :submit-label="t('huvela.intranet.moderation.report.submit')"
    :loading="report.pending"
    :dirty="reason !== undefined && result === null"
  >
    <template #intro>
      {{ t('huvela.intranet.moderation.report.intro') }}
    </template>
    <div
      v-if="result"
      class="flex flex-col gap-3"
    >
      <UAlert
        color="success"
        variant="subtle"
        icon="i-lucide-check"
        :title="t('huvela.intranet.moderation.report.sent')"
        :description="result.hidden ? t('huvela.intranet.moderation.report.hidden') : t('huvela.intranet.moderation.report.queued')"
      />
      <UAlert
        v-if="result.ethics"
        color="info"
        variant="subtle"
        icon="i-lucide-shield"
        :title="t('huvela.intranet.moderation.report.ethics_title')"
        :description="result.ethics.channel?.address
          ? t('huvela.intranet.moderation.report.ethics_address', { address: result.ethics.channel.address })
          : t('huvela.intranet.moderation.report.ethics_no_address')"
      />
    </div>
    <form
      v-else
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
        :label="t('huvela.intranet.moderation.report.reason')"
        required
      >
        <URadioGroup
          v-model="reason"
          :items="reasonItems"
        />
      </UFormField>
      <UAlert
        v-if="harassment"
        color="info"
        variant="subtle"
        icon="i-lucide-shield"
        :title="t('huvela.intranet.moderation.report.ethics_title')"
        :description="t('huvela.intranet.moderation.report.ethics_notice')"
      />
      <UCheckbox
        v-if="harassment"
        v-model="share"
        :label="t('huvela.intranet.moderation.report.share')"
        :description="t('huvela.intranet.moderation.report.share_help')"
      />
      <UFormField
        name="note"
        :label="t('huvela.intranet.moderation.report.note')"
        :description="t('huvela.intranet.moderation.report.note_help')"
      >
        <UTextarea
          v-model="note"
          class="w-full"
          :maxlength="1000"
          :rows="3"
        />
      </UFormField>
    </form>
  </ImansFormSlideover>
</template>
