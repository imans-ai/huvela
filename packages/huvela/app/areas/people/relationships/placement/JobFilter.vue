<script setup lang="ts">
/** The Job filter of the people list: people whose Job or Function today is one of those chosen. */
import { computed } from 'vue';
import { useOrgChoices } from '../../../org';
import { filterValue, filterValues } from '../../frames';

const props = defineProps<{ label: string }>();
const model = defineModel<string>({ default: '' });

const { t } = useI18n();
const choices = useOrgChoices();
const items = computed(() => (choices.data?.jobs ?? []).map(job => ({ value: job.id, label: `${job.title} · ${job.code}` })));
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
      :placeholder="t('huvela.people.relationships_placement.list.any_job')"
      :loading="choices.status === 'loading'"
    />
  </UFormField>
</template>
