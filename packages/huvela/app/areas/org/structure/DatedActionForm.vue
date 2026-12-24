<script setup lang="ts">
/**
 * Closes a unit or stops offering a Job from a date, in a slideover: the date (today by default)
 * and an optional reason. The server refuses while anything still points at the record from that
 * date, and the refusal says what does.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useHuvelaCommand } from '../../../kernel/screens';
import { placeFailure } from './model';

const props = defineProps<{
  action: 'close_unit' | 'deactivate_job';
  /** The record acted on, with the version last read. */
  record: { id: string; version: number; name: string } | null;
  /** The first date offered. */
  today: string;
}>();
const emit = defineEmits<{ done: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const schema = z.object({ on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().max(500) });
const form = useImansForm(schema, { on: props.today, reason: '' });

watch(open, (opened) => {
  if (opened) form.reset({ on: props.today, reason: '' });
});

const path = computed(() => {
  const id = props.record?.id ?? '';
  return props.action === 'close_unit' ? `/api/huvela/ui/org/units/${id}/close` : `/api/huvela/ui/org/jobs/${id}/deactivate`;
});
const command = useHuvelaCommand<{ on: string; reason: string | null }, unknown>('POST', () => path.value);

async function onSubmit() {
  if (!props.record) return;
  const done = await command.run({ on: form.state.on, reason: form.state.reason.trim() || null }, { expectedVersion: props.record.version });
  if (done === undefined) {
    const placed = placeFailure(command.fields, ['on', 'reason']);
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, command.message ?? ''])));
    if (placed.strip) form.formError.value = command.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  emit('done');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`huvela.org.structure.actions.${action}.title`, { name: record?.name ?? '' })"
    :form-id="form.id"
    :submit-label="t(`huvela.org.structure.actions.${action}.confirm`)"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`huvela.org.structure.actions.${action}.intro`) }}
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
        name="on"
        :label="t(`huvela.org.structure.actions.${action}.on`)"
        :description="t(`huvela.org.structure.actions.${action}.on_help`)"
        required
      >
        <UInput
          v-model="form.state.on"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.org.structure.fields.reason')"
        :hint="t('huvela.org.structure.fields.optional')"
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
