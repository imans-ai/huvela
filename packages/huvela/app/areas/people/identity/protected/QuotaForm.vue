<script setup lang="ts">
/**
 * Transcribes the administrative conclusion and sends the supporting file write-only.
 */
import { computed, ref, watch } from 'vue';
import { ACCEPTED_FILES, fileProblem, toBase64 } from '../../../../kernel/documents';
import { type QuotaPayload, useRecordQuotaEligibility } from './queries';
import type { QuotaBasis, QuotaEligibility, QuotaStatus } from './types';

const props = defineProps<{
  personId: string;
  entities: readonly { readonly id: string; readonly name: string }[];
  statuses: readonly QuotaStatus[];
  bases: readonly QuotaBasis[];
  current: QuotaEligibility | null;
  /** The Legal Entity a new determination is for. */
  legalEntityId: string | null;
  today: string;
}>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'identity-protected-quota';
const legalEntity = ref('');
/** What may be recorded: `expired` is only computed on a reading date. */
type RecordedStatus = Exclude<QuotaStatus, 'expired'>;
const status = ref<RecordedStatus>('pending');
const basis = ref<QuotaBasis>('certified_disability');
const assessorName = ref('');
const council = ref('');
const registration = ref('');
const assessedOn = ref(props.today);
const validUntil = ref('');
const evidence = ref<File>();
const formError = ref<string | null>(null);

const entityItems = computed(() => props.entities.map(item => ({ value: item.id, label: item.name })));
const statusItems = computed(() => props.statuses.filter((item): item is RecordedStatus => item !== 'expired').map(item => ({ value: item, label: t(`huvela.people.identity_protected.quota.statuses.${item}`) })));
const basisItems = computed(() => props.bases.map(item => ({ value: item, label: t(`huvela.people.identity_protected.quota.bases.${item}`) })));

watch(open, (opened) => {
  if (!opened) return;
  legalEntity.value = props.current?.legalEntityId ?? props.legalEntityId ?? props.entities[0]?.id ?? '';
  status.value = props.current && props.current.recordedStatus !== 'expired' ? props.current.recordedStatus : 'pending';
  basis.value = props.current?.basis ?? 'certified_disability';
  assessorName.value = props.current?.assessorName ?? '';
  council.value = props.current?.assessorCouncil ?? '';
  registration.value = props.current?.assessorRegistration ?? '';
  assessedOn.value = props.today;
  validUntil.value = props.current?.validUntil ?? '';
  evidence.value = undefined;
  formError.value = null;
});

const record = useRecordQuotaEligibility(() => props.personId);

async function onSubmit() {
  let evidenceBasis: QuotaPayload['basis'] = null;
  if (status.value !== 'pending') {
    const chosen = evidence.value;
    if (!chosen || fileProblem(chosen)) {
      formError.value = t('huvela.people.identity_protected.quota.evidence_required');
      return;
    }
    evidenceBasis = {
      kind: 'transcribed',
      qualification: status.value === 'eligible' ? basis.value : null,
      assessorName: assessorName.value.trim(),
      council: council.value.trim(),
      registration: registration.value.trim(),
      file: { name: chosen.name, content: toBase64(new Uint8Array(await chosen.arrayBuffer())) },
    };
  }
  const saved = await record.run({
    legalEntityId: legalEntity.value,
    status: status.value,
    basis: evidenceBasis,
    assessedOn: assessedOn.value,
    validUntil: validUntil.value || null,
  }, props.current ? { expectedVersion: props.current.version } : {});
  if (!saved) {
    formError.value = record.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.people.identity_protected.quota.form_title')"
    :form-id="formId"
    :submit-label="t('huvela.people.identity_protected.form.save')"
    :loading="record.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.people.identity_protected.quota.form_intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="legalEntityId"
        :label="t('huvela.people.identity_protected.quota.legal_entity')"
        required
      >
        <USelect
          v-model="legalEntity"
          class="w-full"
          :items="entityItems"
          :disabled="current !== null"
        />
      </UFormField>
      <UFormField
        name="status"
        :label="t('huvela.people.identity_protected.quota.status')"
        required
      >
        <USelect
          v-model="status"
          class="w-full"
          :items="statusItems"
        />
      </UFormField>
      <UFormField
        v-if="status === 'eligible'"
        name="basis"
        :label="t('huvela.people.identity_protected.quota.basis')"
        required
      >
        <USelect
          v-model="basis"
          class="w-full"
          :items="basisItems"
        />
      </UFormField>
      <UFormField
        v-if="status !== 'pending'"
        name="assessorName"
        :label="t('huvela.people.identity_protected.quota.assessor')"
        :description="t('huvela.people.identity_protected.quota.assessor_help')"
        required
      >
        <UInput
          v-model="assessorName"
          class="w-full"
          autocomplete="off"
        />
      </UFormField>
      <div
        v-if="status !== 'pending'"
        class="grid gap-4 @md:grid-cols-2"
      >
        <UFormField
          name="council"
          :label="t('huvela.people.identity_protected.quota.council')"
          required
        >
          <UInput
            v-model="council"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="registration"
          :label="t('huvela.people.identity_protected.quota.registration')"
          required
        >
          <UInput
            v-model="registration"
            class="w-full"
          />
        </UFormField>
      </div>
      <div class="grid gap-4 @md:grid-cols-2">
        <UFormField
          name="assessedOn"
          :label="t('huvela.people.identity_protected.quota.assessed_on')"
          required
        >
          <UInput
            v-model="assessedOn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="validUntil"
          :label="t('huvela.people.identity_protected.quota.valid_until')"
        >
          <UInput
            v-model="validUntil"
            type="date"
            class="w-full"
          />
        </UFormField>
      </div>
      <UFormField
        v-if="status !== 'pending'"
        name="evidence"
        :label="t('huvela.people.identity_protected.quota.evidence')"
        :description="t('huvela.people.identity_protected.quota.evidence_help')"
        required
      >
        <UFileUpload
          v-model="evidence"
          :accept="ACCEPTED_FILES"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
