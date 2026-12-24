<script setup lang="ts">
/**
 * The review of one upload, in a slideover: the Document with its versions (the draft opens through
 * a short-lived link), then accept, or reject with a reason the person sees. Accepting issues the
 * version (it becomes immutable evidence, the request is fulfilled and the person's Task can be
 * completed); rejecting opens the request again for a new upload.
 */
import { computed, ref, watch } from 'vue';
import { DocumentViewer, useDocument } from '../../../../kernel/documents';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useReviewDocument } from './queries';

const props = defineProps<{ documentId: string | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.people.requirements_documents.review';
const formId = 'requirements-documents-review';
const decision = ref<string>('accept');
const reason = ref('');
const formError = ref<string | null>(null);

const id = () => props.documentId ?? '';
const document = useDocument(id);
const review = useReviewDocument(id);
const draft = computed(() => document.data?.draft ?? null);
const decisions = computed(() => [
  { value: 'accept', label: t(`${KEY}.accept`) },
  { value: 'reject', label: t(`${KEY}.reject`) },
]);

watch(open, (opened) => {
  if (!opened) return;
  decision.value = 'accept';
  reason.value = '';
  formError.value = null;
  void document.refresh();
});

async function onSubmit() {
  const current = document.data;
  if (!current || !draft.value) return;
  const saved = await review.run(
    { documentId: current.id, versionId: draft.value.id, decision: decision.value === 'reject' ? 'reject' : 'accept', reason: reason.value.trim() || null },
    { expectedVersion: current.version },
  );
  if (!saved) {
    formError.value = review.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.title`)"
    :form-id="formId"
    :submit-label="t(`${KEY}.submit`)"
    :loading="review.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(`${KEY}.intro`) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <HuvelaRegion :query="document">
        <template #default="{ data }">
          <DocumentViewer :document="data" />
        </template>
      </HuvelaRegion>
      <p
        v-if="document.data && !draft"
        class="text-sm text-muted"
      >
        {{ t(`${KEY}.nothing_pending`) }}
      </p>
      <template v-else>
        <UFormField
          name="decision"
          :label="t(`${KEY}.decision`)"
          required
        >
          <URadioGroup
            v-model="decision"
            :items="decisions"
          />
        </UFormField>
        <UFormField
          v-if="decision === 'reject'"
          name="reason"
          :label="t(`${KEY}.reason`)"
          :description="t(`${KEY}.reason_help`)"
          required
        >
          <UTextarea
            v-model="reason"
            class="w-full"
            :rows="3"
          />
        </UFormField>
      </template>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
