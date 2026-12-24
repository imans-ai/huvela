<script setup lang="ts">
/**
 * Picks a colleague from the Directory: type a name, choose from the colleagues the viewer may see
 * (population-aware; never a person under a Visibility Restriction), each with their Job, unit and
 * a badge for a kind other than employee.
 *
 * ```vue
 * <PersonPicker v-model="personId" :label="t('…')" @select="item => relationshipId = item.relationshipId" />
 * ```
 */
import { computed, ref, watch } from 'vue';
import { useDirectoryTypeahead } from './queries';
import type { TypeaheadItem } from './types';

const props = withDefaults(defineProps<{
  /** The accessible name of the control. */
  label: string;
  placeholder?: string | null;
  disabled?: boolean;
}>(), {
  placeholder: null,
  disabled: false,
});
const emit = defineEmits<{ select: [item: TypeaheadItem | null] }>();
const personId = defineModel<string | null>({ default: null });

const { t } = useI18n();
const searchTerm = ref('');
const asked = ref('');
let typing: ReturnType<typeof setTimeout> | undefined;
watch(searchTerm, (value) => {
  clearTimeout(typing);
  typing = setTimeout(() => {
    asked.value = value;
  }, 250);
});

const suggestions = useDirectoryTypeahead(asked);
/** The chosen colleague stays among the items, so the control keeps showing their name. */
const chosen = ref<TypeaheadItem | null>(null);
const items = computed(() => {
  const found = [...(suggestions.data ?? [])];
  if (chosen.value && !found.some(item => item.personId === chosen.value!.personId)) found.unshift(chosen.value);
  return found.map(item => ({
    value: item.personId,
    label: item.name,
    description: [item.jobTitle, item.unitName, item.badge ? t(`huvela.people.directory.kinds.${item.badge}`) : null].filter((part): part is string => !!part).join(' · '),
    avatar: { alt: item.name, src: item.photoUrl },
    item,
  }));
});

function onChange(value: string | null | undefined) {
  const picked = items.value.find(entry => entry.value === value)?.item ?? null;
  chosen.value = picked;
  personId.value = picked?.personId ?? null;
  emit('select', picked);
}
</script>

<template>
  <USelectMenu
    v-model:search-term="searchTerm"
    :model-value="personId ?? undefined"
    value-key="value"
    class="w-full"
    :items="items"
    :ignore-filter="true"
    :loading="suggestions.status === 'loading'"
    :disabled="props.disabled"
    :placeholder="props.placeholder ?? t('huvela.people.directory.picker.placeholder')"
    :aria-label="props.label"
    :search-input="{ placeholder: t('huvela.people.directory.picker.search') }"
    @update:model-value="onChange"
  >
    <template #empty>
      {{ asked.trim() ? t('huvela.people.directory.picker.no_match') : t('huvela.people.directory.picker.type_to_search') }}
    </template>
  </USelectMenu>
</template>
