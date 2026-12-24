<script setup lang="ts">
/**
 * The unit filter of the people list: people assigned today to any of the units chosen or a unit
 * below one. A tree of units, where ticking a unit with units below picks it and all of them.
 */
import { computed } from 'vue';
import { useOrgChoices } from '../../../org';
import { filterValue, filterValues } from '../../frames';
import { UNIT_BRANCH, unitFilterTree } from './filters';

const props = defineProps<{ label: string }>();
const model = defineModel<string>({ default: '' });

const { t } = useI18n();
const choices = useOrgChoices();
const items = computed(() => unitFilterTree(choices.data?.units ?? [], name => t('huvela.people.relationships_placement.list.unit_itself', { name })));
const selected = computed<string[]>({
  get: () => filterValues(model.value),
  set: (values) => {
    model.value = filterValue(values.filter(value => !value.startsWith(UNIT_BRANCH)));
  },
});
</script>

<template>
  <UFormField :label="props.label">
    <ImansTreeMultiSelect
      v-model="selected"
      :items="items"
      :placeholder="t('huvela.people.relationships_placement.list.any_unit')"
      :loading="choices.status === 'loading'"
    />
  </UFormField>
</template>
