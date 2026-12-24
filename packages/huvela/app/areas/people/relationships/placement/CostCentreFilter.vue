<script setup lang="ts">
/** The Cost Centre filter of the people list: people whose cost is allocated today, wholly or in part, to one of the centres chosen. */
import { computed } from 'vue';
import { useOrgChoices } from '../../../org';
import { filterValue, filterValues } from '../../frames';

const props = defineProps<{ label: string }>();
const model = defineModel<string>({ default: '' });

const { t } = useI18n();
const choices = useOrgChoices();
const items = computed(() => (choices.data?.costCentres ?? []).map(centre => ({ value: centre.id, label: `${centre.code} · ${centre.name}` })));
const selected = computed<string[]>({
  get: () => filterValues(model.value),
  set: (values) => {
    model.value = filterValue(values);
  },
});
</script>

<template>
  <UFormField
    v-if="items.length > 0"
    :label="props.label"
  >
    <ImansMultiSelect
      v-model="selected"
      :items="items"
      :placeholder="t('huvela.people.relationships_placement.list.any_cost_centre')"
    />
  </UFormField>
</template>
