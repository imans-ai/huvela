<script setup lang="ts">
/**
 * Picks a Legal Entity, an Establishment or a Work Location among those in use. While there is only
 * one choice it renders nothing and holds that choice, so a single-site customer never sees a
 * structure question (ADR 0004). Narrow it with `legalEntityId` or `establishmentId`.
 *
 * @example
 * <StructurePicker v-model="form.state.legalEntityId" kind="legal_entity" name="legalEntityId" :label="t('…')" />
 */
import { computed, watch } from 'vue';
import { choiceOptions, pickerState } from './forms';
import { useStructureChoices } from './queries';

const props = withDefaults(defineProps<{
  kind: 'legal_entity' | 'establishment' | 'work_location';
  /** The `UFormField` name, for validation messages. */
  name: string;
  label: string;
  legalEntityId?: string | null;
  establishmentId?: string | null;
  /** Offers "none" as a choice (a Work Location of no Establishment, for instance). */
  noneLabel?: string;
  required?: boolean;
}>(), {
  legalEntityId: null,
  establishmentId: null,
  noneLabel: undefined,
  required: false,
});

/** The chosen id; empty for none. */
const model = defineModel<string>({ default: '' });

/** A select item cannot carry an empty value, so "none" has a value of its own inside the picker. */
const NONE = 'none';

const choices = useStructureChoices();
const options = computed(() => {
  if (!choices.data) return [];
  const found = choiceOptions(choices.data, props.kind, { legalEntityId: props.legalEntityId, establishmentId: props.establishmentId });
  return props.noneLabel ? [{ value: NONE, label: props.noneLabel }, ...found] : found;
});
const selected = computed({
  get: () => model.value || (props.noneLabel ? NONE : ''),
  set: (value: string) => {
    model.value = value === NONE ? '' : value;
  },
});
const state = computed(() => pickerState(options.value, selected.value));

watch(state, (next) => {
  if (choices.data && (next.value ?? '') !== selected.value) selected.value = next.value ?? '';
}, { immediate: true });
</script>

<template>
  <UFormField
    v-if="state.visible"
    :name="name"
    :label="label"
    :required="required"
  >
    <USelect
      v-model="selected"
      class="w-full"
      :items="options"
    />
  </UFormField>
</template>
