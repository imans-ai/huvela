<script setup lang="ts">
/**
 * The clinical record of a sickness absence, for a holder of clinical access only: the link to an
 * earlier spell of the same cause ("continues absence X", which changes the employer-paid days
 * already used) and the diagnosis code, recorded only with the patient's express authorisation and
 * never required. Nobody else sees this section.
 */
import { computed, ref, watch } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { useLinkContinuation, useRecordClinicalDetails } from './queries';
import type { Clinical } from './types';

const props = defineProps<{ absenceId: string; clinical: Clinical }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.time_off.leaves.clinical';
const NONE = 'none';
const link = useLinkContinuation(() => props.absenceId);
const details = useRecordClinicalDetails(() => props.absenceId);
const continues = ref<string>(props.clinical.continuesAbsenceId ?? NONE);
const code = ref(props.clinical.diagnosisCode ?? '');
const authorised = ref(props.clinical.diagnosisAuthorised);

watch(() => props.clinical, (value) => {
  continues.value = value.continuesAbsenceId ?? NONE;
  code.value = value.diagnosisCode ?? '';
  authorised.value = value.diagnosisAuthorised;
});

const items = computed(() => [
  { value: NONE, label: t(`${KEY}.not_linked`) },
  ...props.clinical.candidates.map(candidate => ({ value: candidate.absenceId, label: t(`${KEY}.spell`, { from: format.date(candidate.startsOn), to: format.date(candidate.endsOn) }) })),
]);

async function saveLink() {
  const done = await link.run({ continuesAbsenceId: continues.value === NONE ? null : continues.value });
  if (done) emit('changed');
}

async function saveDetails() {
  const done = await details.run({ diagnosisCode: code.value.trim() || null, diagnosisAuthorised: authorised.value });
  if (done) emit('changed');
}
</script>

<template>
  <section class="flex flex-col gap-4 rounded-md border border-default p-4">
    <ImansSectionHeader
      :title="t(`${KEY}.title`)"
      :description="t(`${KEY}.description`)"
      :level="3"
    />
    <UFormField
      name="continuesAbsenceId"
      :label="t(`${KEY}.continues`)"
      :description="t(`${KEY}.continues_help`)"
    >
      <USelect
        v-model="continues"
        :items="items"
        class="w-full"
      />
    </UFormField>
    <UButton
      class="self-start"
      :label="t(`${KEY}.save_link`)"
      :loading="link.pending"
      @click="saveLink"
    />
    <ImansFormError :message="link.message" />
    <UFormField
      name="diagnosisCode"
      :label="t(`${KEY}.diagnosis`)"
      :description="t(`${KEY}.diagnosis_help`)"
    >
      <UInput
        v-model="code"
        class="w-full"
        maxlength="20"
        autocomplete="off"
      />
    </UFormField>
    <UCheckbox
      v-model="authorised"
      :label="t(`${KEY}.authorised`)"
    />
    <UButton
      class="self-start"
      color="neutral"
      variant="outline"
      :label="t(`${KEY}.save_details`)"
      :loading="details.pending"
      @click="saveDetails"
    />
    <ImansFormError :message="details.message" />
  </section>
</template>
