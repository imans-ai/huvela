<script setup lang="ts">
/**
 * The assessed person answers a direct assessment about them, once. The intro says who reads the
 * answer and that it cannot be changed afterwards.
 */
import { watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { placeFailure } from '../model';
import { type ResponseFormState, responseSchema } from './model';
import { BASE } from './queries';

const props = defineProps<{ assessmentId: string; competencyName: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const blank = (): ResponseFormState => ({ response: '' });
const form = useImansForm(responseSchema, blank());

watch(open, (opened) => {
  if (opened) form.reset(blank());
});

const respond = useHuvelaCommand<{ response: string }, { readonly assessmentId: string }>('POST', () => `${BASE}/assessments/${props.assessmentId}/response`);

async function onSubmit() {
  const saved = await respond.run({ response: form.state.response.trim() });
  if (!saved) {
    const placed = placeFailure(respond.fields, Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, respond.message ?? ''])));
    if (placed.strip) form.formError.value = respond.message ?? '';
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
    :title="t('huvela.competencies.response.title', { name: competencyName })"
    :form-id="form.id"
    :submit-label="t('huvela.competencies.response.save')"
    :loading="respond.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.competencies.response.intro') }}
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
        name="response"
        :label="t('huvela.competencies.response.field')"
        required
      >
        <UTextarea
          v-model="form.state.response"
          class="w-full"
          :rows="4"
          maxlength="2000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
