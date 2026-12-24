<script setup lang="ts">
/**
 * Picks one competency of the library (active ones only), shown by name with its code as the
 * secondary line. `v-model` is the competency id.
 */
import { computed } from 'vue';
import { type CompetencyRow, localized } from './model';

const props = withDefaults(defineProps<{
  competencies: readonly CompetencyRow[];
  name: string;
  label?: string;
  /** Ids not offered (already chosen elsewhere in the same form). */
  exclude?: readonly string[];
}>(), { label: undefined, exclude: () => [] });
const model = defineModel<string>({ default: '' });
const { t, locale } = useI18n();

const items = computed(() => props.competencies
  .filter(row => row.state === 'active')
  .filter(row => row.id === model.value || !props.exclude.includes(row.id))
  .map(row => ({ value: row.id, label: localized(row.current.name, locale.value), description: row.code })));
</script>

<template>
  <UFormField
    :name="name"
    :label="label"
  >
    <USelectMenu
      v-model="model"
      :items="items"
      value-key="value"
      :placeholder="t('huvela.competencies.picker.placeholder')"
      class="w-full"
    />
  </UFormField>
</template>
