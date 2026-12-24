<script setup lang="ts">
/**
 * Attributes the marks of an Attribution Inbox entry to a worker, in a slideover: who the worker
 * identifier on that Recorder is, and why. Every mark of the identifier waiting there is attributed,
 * and the Recorder's next files match it by themselves; the journal itself never changes.
 */
import { ref, watch } from 'vue';
import { z } from 'zod';
import { useTimeFormat } from '../../../kernel/time';
import { PersonPicker } from '../../people';
import { type AttributionInboxItem, type AttributionResult, useAttributePunch } from './queries';

const props = defineProps<{ item: AttributionInboxItem | null }>();
const emit = defineEmits<{ attributed: [result: AttributionResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const schema = z.object({ relationshipId: z.string().min(1), reason: z.string().trim().min(1).max(2000) });
const form = useImansForm(schema, { relationshipId: '', reason: '' });
const personId = ref<string | null>(null);
const command = useAttributePunch(() => props.item?.journalId ?? '');

watch(open, (opened) => {
  if (!opened) return;
  form.reset({ relationshipId: '', reason: '' });
  personId.value = null;
});

function onSelect(picked: { relationshipId: string } | null) {
  form.state.relationshipId = picked?.relationshipId ?? '';
}

async function onSubmit() {
  if (!props.item) return;
  const result = await command.run({ relationshipId: form.state.relationshipId, reason: form.state.reason.trim() });
  if (!result) {
    form.clearErrors();
    const field = command.fields.find(name => name === 'relationshipId' || name === 'reason');
    if (field) form.setServerErrors({ [field]: command.message ?? '' });
    else form.formError.value = command.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  emit('attributed', result);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.timeclock.files.attribute.title')"
    :form-id="form.id"
    :submit-label="t('huvela.timeclock.files.attribute.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      <span v-if="props.item">
        {{ t('huvela.timeclock.files.attribute.intro', { count: props.item.marks, recorder: props.item.recorder.name, from: format.date(props.item.firstDate), to: format.date(props.item.lastDate) }) }}
      </span>
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <p
        v-if="props.item"
        class="text-sm text-muted"
      >
        {{ t('huvela.timeclock.files.inbox.identifier', { scheme: t(`huvela.timeclock.files.schemes.${props.item.worker.scheme}`), value: props.item.worker.value }) }}
      </p>
      <UFormField
        name="relationshipId"
        :label="t('huvela.timeclock.files.attribute.worker')"
        :description="t('huvela.timeclock.files.attribute.worker_help')"
        required
      >
        <PersonPicker
          v-model="personId"
          :label="t('huvela.timeclock.files.attribute.worker')"
          @select="onSelect"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.timeclock.files.attribute.reason')"
        :description="t('huvela.timeclock.files.attribute.reason_help')"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
