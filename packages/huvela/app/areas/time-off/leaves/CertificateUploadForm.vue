<script setup lang="ts">
/**
 * The person tells of a sickness or an accident and sends the certificate from a phone: the first
 * day away, the last day if the certificate says one, whether it was an accident at work, and a
 * photo or PDF of the certificate, now or later. For an absence already recorded (`absenceId`) only
 * the file is asked. The form says who may open the file and that a certificate without a diagnosis
 * is valid. Phone-first: one column, large tap targets.
 */
import { computed, reactive, ref } from 'vue';
import { MAX_UPLOAD_BYTES, toUpload } from './file';
import { useSubmitMyCertificate } from './queries';

const props = withDefaults(defineProps<{ absenceId?: string | null; noticeReachDays?: number }>(), { absenceId: null, noticeReachDays: 30 });
const emit = defineEmits<{ sent: [] }>();

const { t } = useI18n();
const KEY = 'huvela.time_off.leaves.my';
const submit = useSubmitMyCertificate();

interface CertificateFormState {
  startsOn: string;
  endsOn: string;
  workAccident: boolean;
}

const state = reactive<CertificateFormState>({ startsOn: '', endsOn: '', workAccident: false });
const chosen = ref<File | null>(null);
const fileError = ref<string | null>(null);
const sent = ref(false);
const forExisting = computed(() => props.absenceId !== null);

function onFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  fileError.value = file !== null && file.size > MAX_UPLOAD_BYTES ? t(`${KEY}.file_too_large`) : null;
  chosen.value = fileError.value ? null : file;
}

async function onSubmit() {
  if (!forExisting.value && !state.startsOn) return;
  const file = chosen.value ? await toUpload(chosen.value) : null;
  const done = await submit.run({
    absenceId: props.absenceId,
    ...(forExisting.value ? {} : { startsOn: state.startsOn, endsOn: state.endsOn || null, workAccident: state.workAccident }),
    file,
  });
  if (!done) return;
  sent.value = true;
  emit('sent');
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <UAlert
      v-if="sent"
      color="success"
      variant="subtle"
      icon="i-lucide-circle-check"
      :title="t(`${KEY}.sent_title`)"
      :description="t(chosen ? `${KEY}.sent_with_file` : `${KEY}.sent_without_file`)"
    />
    <UForm
      v-else
      :state="state"
      class="flex flex-col gap-5"
      @submit="onSubmit"
    >
      <template v-if="!forExisting">
        <UFormField
          name="startsOn"
          :label="t(`${KEY}.starts_on`)"
          :description="t(`${KEY}.starts_on_help`, { days: noticeReachDays })"
          required
        >
          <UInput
            v-model="state.startsOn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="endsOn"
          :label="t(`${KEY}.ends_on`)"
          :description="t(`${KEY}.ends_on_help`)"
        >
          <UInput
            v-model="state.endsOn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField name="workAccident">
          <UCheckbox
            v-model="state.workAccident"
            :label="t(`${KEY}.work_accident`)"
            :description="t(`${KEY}.work_accident_help`)"
          />
        </UFormField>
      </template>
      <UFormField
        name="file"
        :label="t(`${KEY}.file`)"
        :description="t(`${KEY}.file_help`)"
        :error="fileError ?? undefined"
      >
        <input
          type="file"
          accept="image/*,application/pdf"
          capture="environment"
          class="block min-h-16 w-full rounded-md border border-default p-3 text-default"
          :aria-label="t(`${KEY}.file`)"
          @change="onFile"
        >
      </UFormField>
      <UAlert
        color="neutral"
        variant="subtle"
        icon="i-lucide-shield"
        :title="t(`${KEY}.privacy_title`)"
        :description="t(`${KEY}.privacy_body`)"
      />
      <ImansFormError :message="submit.message" />
      <UButton
        type="submit"
        block
        :loading="submit.pending"
        :label="t(forExisting ? `${KEY}.send_file` : `${KEY}.send`)"
        class="min-h-16 justify-center"
      />
    </UForm>
  </div>
</template>
