<script setup lang="ts">
/**
 * Edits a list of relationship conditions (a closed predicate vocabulary): each row
 * is one criterion and every row must hold. Used for a template's selection and an item's
 * conditions. The selection is the template's own versioned rule, not an Audience.
 */
import { computed } from 'vue';
import { useConditionOptions } from './queries';
import type { Predicate } from './types';

const props = withDefaults(defineProps<{ label: string; emptyLabel: string; disabled?: boolean }>(), { disabled: false });
const conditions = defineModel<Predicate[]>({ required: true });

const { t } = useI18n();
const options = useConditionOptions();

const KINDS = ['legal_entity', 'establishment', 'work_location', 'unit', 'job', 'relationship_kind', 'work_arrangement'] as const;
type Kind = (typeof KINDS)[number];
const FIXED: Readonly<Partial<Record<Kind, readonly string[]>>> = {
  relationship_kind: ['employee', 'intern', 'officer', 'contractor', 'external_worker'],
  work_arrangement: ['on_site', 'hybrid', 'remote'],
};

const kindItems = computed(() => KINDS.map(value => ({ value, label: t(`huvela.journeys.engine.predicates.${value}`) })));

function valueItems(kind: string): { value: string; label: string }[] {
  const fixed = FIXED[kind as Kind];
  if (fixed) return fixed.map(value => ({ value, label: t(`huvela.journeys.engine.predicate_values.${value}`) }));
  const source = options.value[kind as keyof typeof options.value];
  return source ? [...source] : [];
}

const valuesOf = (condition: Predicate): string[] => ('values' in condition ? [...condition.values] : []);

function replace(index: number, next: Predicate): void {
  conditions.value = conditions.value.map((item, at) => (at === index ? next : item));
}

function setKind(index: number, kind: string): void {
  replace(index, kind === 'unit' ? { kind: 'unit', values: [], descendants: true } : { kind: kind as Exclude<Kind, 'unit'>, values: [] });
}

function setValues(index: number, values: string[]): void {
  const current = conditions.value[index];
  if (!current || current.kind === 'manages_people') return;
  replace(index, current.kind === 'unit' ? { ...current, values } : { ...current, values });
}

function add(): void {
  conditions.value = [...conditions.value, { kind: 'establishment', values: [] }];
}

function remove(index: number): void {
  conditions.value = conditions.value.filter((_, at) => at !== index);
}
</script>

<template>
  <fieldset class="flex flex-col gap-2">
    <legend class="text-sm font-medium text-highlighted">
      {{ props.label }}
    </legend>
    <p
      v-if="conditions.length === 0"
      class="text-sm text-muted"
    >
      {{ props.emptyLabel }}
    </p>
    <div
      v-for="(condition, index) in conditions"
      :key="index"
      class="flex flex-col gap-2 @3xl:flex-row @3xl:items-center"
    >
      <USelect
        :model-value="KINDS.find(kind => kind === condition.kind)"
        class="w-full @3xl:w-56"
        :items="kindItems"
        :disabled="disabled"
        :aria-label="t('huvela.journeys.engine.conditions.kind')"
        @update:model-value="(value) => setKind(index, String(value))"
      />
      <USelectMenu
        :model-value="valuesOf(condition)"
        class="w-full"
        multiple
        value-key="value"
        :items="valueItems(condition.kind)"
        :disabled="disabled"
        :aria-label="t('huvela.journeys.engine.conditions.values')"
        @update:model-value="(value) => setValues(index, [...(value as string[])])"
      />
      <ImansIconButton
        v-if="!disabled"
        icon="i-lucide-x"
        :label="t('huvela.journeys.engine.conditions.remove')"
        @click="remove(index)"
      />
    </div>
    <div>
      <UButton
        :label="t('huvela.journeys.engine.conditions.add')"
        icon="i-lucide-plus"
        color="neutral"
        variant="outline"
        :disabled="disabled"
        @click="add"
      />
    </div>
  </fieldset>
</template>
