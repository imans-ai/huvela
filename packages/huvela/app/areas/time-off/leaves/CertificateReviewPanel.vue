<script setup lang="ts">
/**
 * One certificate for its reviewer: the administrative facts as received, which the reviewer
 * completes (issued on, days recommended, period, issuer and registration), and the decision:
 * accept (a reported absence becomes confirmed), ask for information or refuse, with a note the
 * person reads. The file opens only here, after the reviewer states why; every open is logged. The
 * diagnosis is never part of the review.
 */
import { reactive, ref, watch } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { useOpenCertificateFile, useReviewCertificate } from './queries';
import { type Certificate, type CertificateDecision, certificateColor } from './types';

const props = defineProps<{ certificate: Certificate }>();
const emit = defineEmits<{ reviewed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.time_off.leaves.review';
const review = useReviewCertificate(() => props.certificate.id);
const openFile = useOpenCertificateFile(() => props.certificate.id);

interface FactsState {
  issuedOn: string;
  daysRecommended: string;
  periodFrom: string;
  periodTo: string;
  issuerName: string;
  issuerRegistration: string;
  note: string;
}

const fresh = (): FactsState => ({
  issuedOn: props.certificate.issuedOn ?? '',
  daysRecommended: props.certificate.daysRecommended === null ? '' : String(props.certificate.daysRecommended),
  periodFrom: props.certificate.periodFrom ?? '',
  periodTo: props.certificate.periodTo ?? '',
  issuerName: props.certificate.issuerName ?? '',
  issuerRegistration: props.certificate.issuerRegistration ?? '',
  note: '',
});
const state = reactive<FactsState>(fresh());
const reason = ref('');
watch(() => props.certificate.id, () => Object.assign(state, fresh()));

async function decide(decision: CertificateDecision) {
  const days = state.daysRecommended.trim();
  const done = await review.run({
    decision,
    note: state.note.trim() || null,
    issuedOn: state.issuedOn || null,
    daysRecommended: days ? Number(days) : null,
    periodFrom: state.periodFrom || null,
    periodTo: state.periodTo || null,
    issuerName: state.issuerName || null,
    issuerRegistration: state.issuerRegistration || null,
  }, { expectedVersion: props.certificate.version });
  if (done) emit('reviewed');
}

async function showFile() {
  const link = await openFile.run({ reason: reason.value.trim() });
  if (link) window.open(link.url, '_blank', 'noopener');
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex flex-col gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-heading text-lg font-medium text-highlighted">{{ props.certificate.personName }}</span>
        <UBadge
          :label="t(`huvela.time_off.leaves.certificate_states.${props.certificate.reviewState}`)"
          :color="certificateColor(props.certificate.reviewState)"
          variant="subtle"
        />
      </div>
      <p class="text-sm text-muted">
        {{ t(`${KEY}.received`, { date: format.instant(props.certificate.receivedAt), by: t(`${KEY}.submitters.${props.certificate.submittedBy}`) }) }}
      </p>
      <p
        v-if="props.certificate.absenceStartsOn"
        class="text-sm text-muted"
      >
        {{ t(`${KEY}.absence`, { from: format.date(props.certificate.absenceStartsOn), to: props.certificate.absenceEndsOn ? format.date(props.certificate.absenceEndsOn) : t('huvela.time_off.leaves.none') }) }}
      </p>
      <UAlert
        v-if="props.certificate.beyondRecordedEnd"
        color="warning"
        variant="subtle"
        icon="i-lucide-calendar-plus"
        :title="t(`${KEY}.beyond_end`)"
      />
      <UAlert
        v-if="props.certificate.earlierSpellNearby"
        color="neutral"
        variant="subtle"
        icon="i-lucide-link"
        :title="t(`${KEY}.earlier_spell`)"
      />
    </header>

    <section
      v-if="props.certificate.hasFile"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader
        :title="t(`${KEY}.file_title`)"
        :description="t(`${KEY}.file_help`)"
        :level="3"
      />
      <UFormField
        name="reason"
        :label="t(`${KEY}.reason`)"
        required
      >
        <UInput
          v-model="reason"
          class="w-full"
        />
      </UFormField>
      <UButton
        class="self-start"
        icon="i-lucide-file-search"
        color="neutral"
        variant="outline"
        :label="t(`${KEY}.open_file`)"
        :disabled="reason.trim().length === 0"
        :loading="openFile.pending"
        @click="showFile"
      />
      <ImansFormError :message="openFile.message" />
    </section>
    <p
      v-else
      class="text-muted"
    >
      {{ t(`${KEY}.no_file`) }}
    </p>

    <UForm
      :state="state"
      class="flex flex-col gap-4"
    >
      <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
        <UFormField
          name="issuedOn"
          :label="t(`${KEY}.issued_on`)"
        >
          <UInput
            v-model="state.issuedOn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="daysRecommended"
          :label="t(`${KEY}.days_recommended`)"
        >
          <UInput
            v-model="state.daysRecommended"
            type="number"
            min="0"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="periodFrom"
          :label="t(`${KEY}.period_from`)"
        >
          <UInput
            v-model="state.periodFrom"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="periodTo"
          :label="t(`${KEY}.period_to`)"
        >
          <UInput
            v-model="state.periodTo"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="issuerName"
          :label="t(`${KEY}.issuer_name`)"
        >
          <UInput
            v-model="state.issuerName"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="issuerRegistration"
          :label="t(`${KEY}.issuer_registration`)"
        >
          <UInput
            v-model="state.issuerRegistration"
            class="w-full"
          />
        </UFormField>
      </div>
      <UFormField
        name="note"
        :label="t(`${KEY}.note`)"
        :description="t(`${KEY}.note_help`)"
      >
        <UTextarea
          v-model="state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="review.message" />
      <div class="flex flex-wrap gap-2">
        <UButton
          icon="i-lucide-check"
          :label="t(`${KEY}.accept`)"
          :loading="review.pending"
          @click="decide('accepted')"
        />
        <UButton
          color="neutral"
          variant="outline"
          :label="t(`${KEY}.ask_information`)"
          :loading="review.pending"
          @click="decide('needs_information')"
        />
        <UButton
          color="error"
          variant="outline"
          :label="t(`${KEY}.reject`)"
          :loading="review.pending"
          @click="decide('rejected')"
        />
      </div>
    </UForm>
  </div>
</template>
