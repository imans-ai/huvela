<script setup lang="ts">
/**
 * Sets a Rehire Note: a dated "review advised" with a closed category and a factual note, kept 24
 * months and confirmed by a second holder. Never "not eligible", never an opinion of the person;
 * the person sees it in their own data export.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useOffboardingCommands } from './queries';
import { REHIRE_CATEGORIES, type RehireCategory } from './types';

const props = defineProps<{ caseId: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useOffboardingCommands();
const KEY = 'huvela.journeys.offboarding.rehire';

interface RehireState {
  category: RehireCategory;
  note: string;
}

const schema = z.object({ category: z.enum(REHIRE_CATEGORIES), note: z.string().trim().min(1).max(1000) });
const initial = (): RehireState => ({ category: 'open_legal_matter', note: '' });
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const categoryItems = computed(() => REHIRE_CATEGORIES.map(value => ({ value, label: t(`${KEY}.categories.${value}`) })));

async function onSubmit(): Promise<void> {
  const saved = await commands.setRehire.run({ caseId: props.caseId, category: form.state.category, note: form.state.note.trim() });
  if (!saved) {
    form.formError.value = commands.setRehire.message ?? null;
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
    :title="t(`${KEY}.title`)"
    :form-id="form.id"
    :submit-label="t(`${KEY}.submit`)"
    :loading="commands.setRehire.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.intro`) }}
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
        name="category"
        :label="t(`${KEY}.category`)"
        required
      >
        <USelect
          v-model="form.state.category"
          class="w-full"
          :items="categoryItems"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t(`${KEY}.note`)"
        :description="t(`${KEY}.note_help`)"
        required
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="4"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
