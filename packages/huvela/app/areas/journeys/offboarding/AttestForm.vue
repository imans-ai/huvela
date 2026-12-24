<script setup lang="ts">
/**
 * HR attests what a protection source could not say: what it knows from outside Huvela, in its own
 * words, recorded with its name and time. Missing information is never clear, so the case is not
 * submitted until every unknown source is attested.
 */
import { watch } from 'vue';
import { z } from 'zod';
import { useOffboardingCommands } from './queries';
import { sourceLabelKey } from './types';

const props = defineProps<{ caseId: string; source: string | null; code: string | null; version: number }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useOffboardingCommands();
const KEY = 'huvela.journeys.offboarding.assessment';
const sourceName = (source: string) => {
  const key = sourceLabelKey(source);
  return key ? t(key) : source;
};
const schema = z.object({ statement: z.string().trim().min(1).max(1000) });
const form = useImansForm(schema, { statement: '' });

watch(open, (opened) => {
  if (opened) form.reset({ statement: '' });
});

async function onSubmit(): Promise<void> {
  if (!props.source || !props.code) return;
  const saved = await commands.attest.run({ caseId: props.caseId, source: props.source, code: props.code, statement: form.state.statement.trim() }, { expectedVersion: props.version });
  if (!saved) {
    form.formError.value = commands.attest.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.attest_title`)"
    :form-id="form.id"
    :submit-label="t(`${KEY}.attest_submit`)"
    :loading="commands.attest.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ source ? t(`${KEY}.attest_intro`, { source: sourceName(source) }) : '' }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="statement"
        :label="t(`${KEY}.statement`)"
        :description="t(`${KEY}.statement_help`)"
        required
      >
        <UTextarea
          v-model="form.state.statement"
          class="w-full"
          :rows="4"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
