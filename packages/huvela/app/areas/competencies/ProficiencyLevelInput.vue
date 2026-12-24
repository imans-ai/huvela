<script setup lang="ts">
/**
 * Choosing a level of a Proficiency Scale: one full-width choice per level with its name and its
 * behavioural anchor, so the meaning of each level is read before it is chosen (also on a phone).
 * `v-model` is the level number, `null` while nothing is chosen.
 */
import { computed } from 'vue';
import { type LocalizedText, localized } from './model';

const props = defineProps<{
  levels: readonly { readonly level: number; readonly name: LocalizedText; readonly anchor: LocalizedText }[];
  name: string;
  label: string;
}>();
const model = defineModel<number | null>({ default: null });
const { t, locale } = useI18n();

const items = computed(() => props.levels.map(level => ({
  value: level.level,
  label: t('huvela.competencies.levels.numbered', { level: level.level, name: localized(level.name, locale.value) }),
  description: localized(level.anchor, locale.value),
})));
</script>

<template>
  <UFormField
    :name="name"
    :label="label"
  >
    <URadioGroup
      :model-value="model ?? undefined"
      :items="items"
      variant="card"
      class="w-full"
      @update:model-value="model = $event ?? null"
    />
  </UFormField>
</template>
