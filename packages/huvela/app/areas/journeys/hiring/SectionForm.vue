<script setup lang="ts">
/**
 * One Collection Section as a form: its fields, drawn from what the owning area declares (text,
 * e-mail, phone, date, country or a choice), sent by the hire on My hiring or by HR as assisted
 * entry. It starts from the values waiting for review, so a returned section is corrected rather
 * than typed again. The server checks the shape again and the owner checks the content when HR
 * accepts it.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useSubmitSection } from './queries';
import { type CollectionField, type CollectionMode, type SectionChanged, type SectionView, sentValues, startingValues } from './types';

const props = defineProps<{ caseId: string; section: SectionView; mode: CollectionMode }>();
const emit = defineEmits<{ saved: [changed: SectionChanged] }>();

const { t } = useI18n();
const submit = useSubmitSection(props.mode);

const schema = computed(() => z.object(Object.fromEntries(props.section.fields.map((field) => {
  const text = z.string().max(field.max ?? 300);
  return [field.key, field.required ? text.trim().min(1, t('huvela.journeys.hiring.collection.required')) : text];
}))));

const form = useImansForm(schema.value, startingValues(props.section));

watch(() => [props.section.key, props.section.version], () => form.reset(startingValues(props.section)));

const inputType = (field: CollectionField) => ({ email: 'email', phone: 'tel', date: 'date', text: 'text', country: 'text', choice: 'text' })[field.type];
const autocomplete = (field: CollectionField) => ({ email: 'email', phone: 'tel', country: 'country' } as Record<string, string>)[field.type] ?? 'on';
const choiceItems = (field: CollectionField) => (field.options ?? []).map(value => ({ value, label: t(`${field.labelKey}_options.${value}`) }));

async function onSubmit(): Promise<void> {
  const saved = await submit.run({ caseId: props.caseId, section: props.section.key, values: sentValues(props.section, form.state) }, { expectedVersion: props.section.version });
  if (!saved) {
    form.formError.value = submit.message ?? null;
    return;
  }
  form.markSaved();
  emit('saved', saved);
}
</script>

<template>
  <UForm
    :id="form.id"
    :ref="form.id"
    :schema="form.schema"
    :state="form.state"
    class="flex flex-col gap-4"
    @submit="onSubmit"
  >
    <UFormField
      v-for="field in section.fields"
      :key="field.key"
      :name="field.key"
      :label="t(field.labelKey)"
      :required="field.required"
    >
      <USelect
        v-if="field.type === 'choice'"
        v-model="form.state[field.key]"
        class="w-full"
        :items="choiceItems(field)"
      />
      <UInput
        v-else
        v-model="form.state[field.key]"
        class="w-full"
        :type="inputType(field)"
        :autocomplete="autocomplete(field)"
        :maxlength="field.max"
      />
    </UFormField>
    <ImansFormError :message="form.formError.value" />
    <div class="flex justify-end">
      <UButton
        type="submit"
        icon="i-lucide-send"
        :label="mode === 'participant' ? t('huvela.journeys.hiring.collection.send') : t('huvela.journeys.hiring.collection.enter')"
        :loading="submit.pending"
      />
    </div>
  </UForm>
</template>
