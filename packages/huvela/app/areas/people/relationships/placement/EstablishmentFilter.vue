<script setup lang="ts">
/** The Establishment filter of the people list: people working today at one of the Establishments chosen; hidden while there is one. */
import { computed } from 'vue';
import { useStructureChoices } from '../../../../kernel/structure';
import { filterValue, filterValues } from '../../frames';

const props = defineProps<{ label: string }>();
const model = defineModel<string>({ default: '' });

const { t } = useI18n();
const choices = useStructureChoices();
const items = computed(() => (choices.data?.establishments ?? []).map(place => ({ value: place.id, label: place.name })));
const selected = computed<string[]>({
  get: () => filterValues(model.value),
  set: (values) => {
    model.value = filterValue(values);
  },
});
</script>

<template>
  <UFormField
    v-if="items.length > 1"
    :label="props.label"
  >
    <ImansMultiSelect
      v-model="selected"
      :items="items"
      :placeholder="t('huvela.people.relationships_placement.list.any_establishment')"
    />
  </UFormField>
</template>
