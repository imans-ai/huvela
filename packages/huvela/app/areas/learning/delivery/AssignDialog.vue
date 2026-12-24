<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { z } from 'zod';
import { PersonPicker } from '../../people';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ saved: [] }>();
const { t } = useI18n();
const person = ref<string | null>(null);
const originRef = ref('');
const form = reactive({ relationshipId: '', itemId: '', dueOn: '', reason: '' });
const schema = z.object({ relationshipId: z.uuid(), itemId: z.string().min(1), dueOn: z.string(), reason: z.string().max(1000) });
const catalogue = useHuvelaQuery<{ id: string; title: string | null; state: string }[]>('/api/huvela/ui/learning/catalogue');
const paths = useHuvelaQuery<{ id: string; published: { definition: { title: string } } | null }[]>('/api/huvela/ui/learning/paths');
const choices = computed(() => [
  ...(catalogue.data ?? []).flatMap(row => row.state === 'published' && row.title ? [{ label: row.title, value: `item:${row.id}` }] : []),
  ...(paths.data ?? []).flatMap(row => row.published ? [{ label: row.published.definition.title, value: `path:${row.id}` }] : []),
]);
const save = useHuvelaCommand('POST', '/api/huvela/ui/learning/assignments');
watch(open, (value) => {
  if (!value) return;
  originRef.value = crypto.randomUUID();
  person.value = null;
  Object.assign(form, { relationshipId: '', itemId: '', dueOn: '', reason: '' });
});
async function submit() {
  const [kind, id] = form.itemId.split(':');
  if (!id || (kind !== 'item' && kind !== 'path')) return;
  const saved = await save.run({ relationshipId: form.relationshipId, target: { kind, id }, origin: 'administrator',
    originRef: originRef.value, dueOn: form.dueOn || undefined, reason: form.reason || undefined }, { idempotencyKey: originRef.value });
  if (!saved) return;
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.learning.delivery.assign')"
    form-id="learning-assign-form"
    :submit-label="t('huvela.learning.delivery.assign')"
    :loading="save.pending"
  >
    <UForm
      id="learning-assign-form"
      :state="form"
      :schema="schema"
      class="space-y-4"
      @submit="submit"
    >
      <UFormField
        name="relationshipId"
        :label="t('huvela.learning.delivery.worker')"
        required
      >
        <PersonPicker
          v-model="person"
          :label="t('huvela.learning.delivery.worker')"
          @select="form.relationshipId = $event?.relationshipId ?? ''"
        />
      </UFormField>
      <UFormField
        name="itemId"
        :label="t('huvela.learningPaths.course')"
        required
      >
        <USelect
          v-model="form.itemId"
          :items="choices"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="dueOn"
        :label="t('huvela.learning.delivery.date')"
      >
        <UInput
          v-model="form.dueOn"
          type="date"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.learning.delivery.reason')"
      >
        <UTextarea
          v-model="form.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError
        v-if="save.message"
        :message="save.message"
      />
    </UForm>
  </ImansFormSlideover>
</template>
