<script setup lang="ts">
/**
 * The merge itself, in a slideover opened from the merge review page: what will happen, said once
 * more (the absorbed record becomes a tombstone pointing at the survivor; there is no undo), and the
 * reason, which the audit trail keeps. Sends the absorbed Person's version, so a change made since
 * the review is a conflict.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useMergePersons } from './queries';
import type { MergePreview, MergeResult } from './types';

const props = defineProps<{ preview: MergePreview }>();
const emit = defineEmits<{ merged: [result: MergeResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const schema = z.object({ reason: z.string().trim().min(1).max(1000) });
const form = useImansForm(schema, { reason: '' });
const merge = useMergePersons();

watch(open, (opened) => {
  if (opened) form.reset({ reason: '' });
});

const consequence = computed(() => t('huvela.people.identity_lifecycle.merge.consequence', {
  absorbed: props.preview.absorbed.displayName,
  survivor: props.preview.survivor.displayName,
}));

async function onSubmit() {
  const merged = await merge.run(
    { survivorId: props.preview.survivor.personId, absorbedId: props.preview.absorbed.personId, reason: form.state.reason.trim() },
    { expectedVersion: props.preview.absorbed.version },
  );
  if (!merged) {
    form.clearErrors();
    if (merge.fields.includes('reason')) form.setServerErrors({ reason: merge.message ?? '' });
    else form.formError.value = merge.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  emit('merged', merged);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.people.identity_lifecycle.merge.form_title')"
    :form-id="form.id"
    :submit-label="t('huvela.people.identity_lifecycle.merge.submit')"
    :loading="merge.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ consequence }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UAlert
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="t('huvela.people.identity_lifecycle.merge.no_undo')"
      />
      <UFormField
        name="reason"
        :label="t('huvela.people.identity_lifecycle.merge.reason')"
        :description="t('huvela.people.identity_lifecycle.merge.reason_help')"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          :rows="3"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
