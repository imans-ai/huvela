<script setup lang="ts">
/** The External Party filter of the people list: Persons whose contract names that party. */
import { computed } from 'vue';
import { useExternalParties } from './queries';

defineProps<{ label: string }>();
const model = defineModel<string>({ default: '' });

const { t } = useI18n();
const ANY = 'any';
const parties = useExternalParties({ text: '', role: null, includeArchived: true });
const items = computed<{ value: string; label: string }[]>(() => [
  { value: ANY, label: t('huvela.people.relationships_external.list.any_party') },
  ...(parties.data?.parties ?? []).map(party => ({ value: party.id, label: party.name })),
]);
const selected = computed({
  get: () => model.value || ANY,
  set: (value: string) => {
    model.value = value === ANY ? '' : value;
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
