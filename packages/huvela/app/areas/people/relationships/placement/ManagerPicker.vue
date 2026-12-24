<script setup lang="ts">
/**
 * Picks relationships that may be named as a manager on a date, by typing their names: confirmed,
 * active and allowed to manage, of any Legal Entity, inside the viewer's population. Each choice
 * names the Person, the Job and the Legal Entity, so a person with two relationships is told apart.
 * With `multiple` it picks several (Dotted-line Managers).
 *
 * @example
 * <UFormField name="managerRelationshipId" :label="t('…')">
 *   <ManagerPicker v-model="state.managerRelationshipId" :on="effectiveDate" />
 * </UFormField>
 */
import { computed, ref, watch } from 'vue';
import { useManagerCandidates } from './queries';
import type { ManagerCandidate } from './types';

const props = withDefaults(defineProps<{ on: string; multiple?: boolean; excludeIds?: readonly string[] }>(), {
  multiple: false,
  excludeIds: () => [],
});

/** The chosen relationship id (empty for none), or the ids when `multiple`. */
const model = defineModel<string | string[]>({ default: '' });

const { t } = useI18n();
const text = ref('');
const matches = useManagerCandidates(text, () => props.on);
/** Every candidate seen, so a chosen one keeps its label when the search changes. */
const seen = ref(new Map<string, string>());
const labelOf = (candidate: ManagerCandidate) => [candidate.displayName, candidate.job, candidate.legalEntity].filter(Boolean).join(' · ');

watch(() => matches.data, (found) => {
  for (const candidate of found ?? []) seen.value.set(candidate.relationshipId, labelOf(candidate));
}, { immediate: true });

const chosen = computed<string[]>(() => {
  if (Array.isArray(model.value)) return model.value;
  return model.value ? [model.value] : [];
});
const items = computed(() => {
  const ids = [...new Set([...chosen.value, ...(matches.data ?? []).map(candidate => candidate.relationshipId)])].filter(id => !props.excludeIds.includes(id));
  return ids.map(id => ({ value: id, label: seen.value.get(id) ?? t('huvela.people.relationships_placement.fields.manager_unknown') }));
});
const one = computed<string>({
  get: () => (Array.isArray(model.value) ? model.value[0] ?? '' : model.value),
  set: (value) => {
    model.value = value;
  },
});
const many = computed<string[]>({
  get: () => chosen.value,
  set: (value) => {
    model.value = value;
  },
});
const loading = computed(() => matches.status === 'loading' && text.value.trim() !== '');
</script>

<template>
  <USelectMenu
    v-if="props.multiple"
    v-model="many"
    v-model:search-term="text"
    class="w-full"
    value-key="value"
    multiple
    ignore-filter
    :items="items"
    :loading="loading"
    :placeholder="t('huvela.people.relationships_placement.fields.manager_search')"
  />
  <USelectMenu
    v-else
    v-model="one"
    v-model:search-term="text"
    class="w-full"
    value-key="value"
    ignore-filter
    :items="items"
    :loading="loading"
    :placeholder="t('huvela.people.relationships_placement.fields.manager_search')"
  />
</template>
