<script setup lang="ts">
/** The Legal Entity filter of the people list: one or several Legal Entities; hidden while the Organization has one. */
import { computed } from 'vue';
import { useStructureChoices } from '../../../../kernel/structure';
import { filterValue, filterValues } from '../../frames';

const props = defineProps<{ label: string }>();
const model = defineModel<string>({ default: '' });

const { t } = useI18n();
const choices = useStructureChoices();
const items = computed(() => (choices.data?.legalEntities ?? []).map(entity => ({ value: entity.id, label: entity.name })));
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
      :placeholder="t('huvela.people.relationships_core.list.any_legal_entity')"
    />
  </UFormField>
</template>
