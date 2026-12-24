<script setup lang="ts">
/** The status filter of the people list: Persons with a relationship the viewer may see in one of the states chosen. */
import { computed } from 'vue';
import { filterValue, filterValues } from '../../frames';
import { STATUS_FILTER_VALUES } from './types';

const props = defineProps<{ label: string }>();
const model = defineModel<string>({ default: '' });

const { t } = useI18n();
const items = computed(() => STATUS_FILTER_VALUES.map(value => ({ value: String(value), label: t(`huvela.people.relationships_core.states.${value}`) })));
const selected = computed<string[]>({
  get: () => filterValues(model.value),
  set: (values) => {
    model.value = filterValue(values);
  },
});
</script>

<template>
  <UFormField :label="props.label">
    <ImansMultiSelect
      v-model="selected"
      :items="items"
      :placeholder="t('huvela.people.relationships_core.list.any_status')"
    />
  </UFormField>
</template>
