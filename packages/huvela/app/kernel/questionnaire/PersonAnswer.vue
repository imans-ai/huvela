<script setup lang="ts">
/**
 * The field of a Person question: a search by name over the people the Respondent may name,
 * through their admission's people search (two letters at least).
 *
 * @example
 * <PersonAnswer :admission-id="admission.id" item="cover" :model-value="answers.cover" @update:model-value="value => answers.cover = value" />
 */
import { computed, ref } from 'vue';
import { useHuvelaQuery } from '../screens';
import type { PersonOption } from './answers';

const props = defineProps<{
  /** The admission whose people search answers. */
  admissionId: string;
  /** The Person question's item id. */
  item: string;
  modelValue: string | null;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string | null];
}>();

const { t } = useI18n();
const text = ref('');
/** The name of the chosen Person, kept so the field still shows it when a new search no longer matches. */
const chosen = ref<PersonOption | null>(null);

const matches = useHuvelaQuery<readonly PersonOption[]>(
  () => `/api/huvela/ui/questionnaire/admissions/${encodeURIComponent(props.admissionId)}/people`,
  {
    query: () => ({ item: props.item, text: text.value.trim() }),
    isEmpty: rows => rows.length === 0,
  },
);

const items = computed(() => {
  const found = (matches.data ?? []).map(person => ({ value: person.personId, label: person.displayName }));
  const current = chosen.value;
  if (current && current.personId === props.modelValue && !found.some(entry => entry.value === current.personId)) {
    found.unshift({ value: current.personId, label: current.displayName });
  }
  return found;
});

const emptyText = computed(() => (text.value.trim().length < 2 ? t('huvela.questionnaire.answer.person_empty') : t('huvela.questionnaire.answer.person_none')));

function choose(value: unknown) {
  const personId = typeof value === 'string' && value !== '' ? value : null;
  const entry = items.value.find(option => option.value === personId);
  chosen.value = entry ? { personId: entry.value, displayName: entry.label } : null;
  emit('update:modelValue', personId);
}
</script>

<template>
  <USelectMenu
    v-model:search-term="text"
    :model-value="modelValue ?? undefined"
    class="w-full"
    value-key="value"
    ignore-filter
    icon="i-lucide-search"
    :items="items"
    :placeholder="t('huvela.questionnaire.answer.person_placeholder')"
    :search-input="{ placeholder: t('huvela.questionnaire.answer.person_placeholder') }"
    :loading="matches.status === 'loading'"
    @update:model-value="choose"
  >
    <template #empty>
      {{ emptyText }}
    </template>
  </USelectMenu>
</template>
