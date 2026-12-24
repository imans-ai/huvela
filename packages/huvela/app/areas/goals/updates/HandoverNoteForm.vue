<script setup lang="ts">
/**
 * The previous manager's hand-over note on one goal, in a slideover: one note per goal, within 30
 * days of the change, about the work. The person and the new manager are asked to see it in their
 * Inbox.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useTimeFormat } from '../../../kernel/time';
import type { AttentionRow } from './model';
import { useHandoverNote } from './queries';

const props = defineProps<{ row: AttentionRow }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.goals.updates.handover';
const schema = z.object({ text: z.string().trim().min(1).max(2000) });
const form = useImansForm(schema, { text: '' });
watch(open, (opened) => {
  if (opened) form.reset({ text: '' });
});

const note = useHandoverNote(() => props.row.goalId);
const pending = computed(() => note.pending);

async function onSubmit(): Promise<void> {
  const saved = await note.run({ text: form.state.text.trim() });
  if (!saved) {
    form.clearErrors();
    form.formError.value = note.message ?? '';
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
    :title="t(`${KEY}.form_title`)"
    :form-id="form.id"
    :submit-label="t(`${KEY}.submit`)"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.intro`, { title: row.title, owner: row.ownerLabel ?? t('huvela.goals.plans.owner.hidden'), until: row.until ? format.date(row.until) : '—' }) }}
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
        name="text"
        :label="t(`${KEY}.text`)"
        :description="t('huvela.goals.plans.fields.description_help')"
        required
      >
        <UTextarea
          v-model="form.state.text"
          class="w-full"
          :rows="5"
          maxlength="2000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
