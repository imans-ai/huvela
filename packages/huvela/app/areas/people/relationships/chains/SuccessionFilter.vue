<script setup lang="ts">
/** The succession filter of the people list: Persons with a relationship that follows a predecessor, of one kind or any. */
import { computed } from 'vue';
import { SUCCESSION_KINDS } from './types';

defineProps<{ label: string }>();
const model = defineModel<string>({ default: '' });

const { t } = useI18n();
const ALL = 'all';
const items = computed<{ value: string; label: string }[]>(() => [
  { value: ALL, label: t('huvela.people.relationships_chains.list.all_relationships') },
  { value: 'any', label: t('huvela.people.relationships_chains.list.any_succession') },
  ...SUCCESSION_KINDS.map(value => ({ value, label: t(`huvela.people.relationships_chains.succession.${value}`) })),
]);
const selected = computed({
  get: () => model.value || ALL,
  set: (value: string) => {
    model.value = value === ALL ? '' : value;
  },
});
</script>

<template>
  <USelect
    v-model="selected"
    :items="items"
    :aria-label="label"
  />
</template>
