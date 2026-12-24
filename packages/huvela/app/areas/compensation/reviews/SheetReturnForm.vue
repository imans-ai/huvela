<script setup lang="ts">
/**
 * Returns a submitted Planner Sheet to its planner with a note, in a slideover: by the planner
 * above or by compensation.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { noteSchema } from './model';

const props = defineProps<{ sheet: { id: string; version: number; unit: string } }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const form = useImansForm(noteSchema, { note: '' });

watch(open, (opened) => {
  if (opened) form.reset({ note: '' });
});

const send = useHuvelaCommand<{ note: string }, unknown>('POST', () => `/api/huvela/ui/compensation/team/review-sheets/${props.sheet.id}/return`);
const pending = computed(() => send.pending);

async function onSubmit() {
  const saved = await send.run({ note: form.state.note.trim() }, { expectedVersion: props.sheet.version });
  if (!saved) {
    form.formError.value = send.message ?? '';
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
    :title="t('huvela.compensation.reviews.worksheet.return_title', { unit: sheet.unit })"
    :form-id="form.id"
    :submit-label="t('huvela.compensation.reviews.worksheet.return_sheet')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="note"
        :label="t('huvela.compensation.reviews.worksheet.return_note')"
        required
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
          maxlength="1000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
