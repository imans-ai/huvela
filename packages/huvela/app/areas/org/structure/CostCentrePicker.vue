<script setup lang="ts">
/**
 * Picks a Cost Centre among those active on a date and usable for a Legal Entity (its own and the
 * unrestricted ones): the Cost Centre picker of any screen. `noneLabel` offers "none" as a choice.
 *
 * @example
 * <UFormField name="defaultCostCentreId" :label="t('…')">
 *   <CostCentrePicker v-model="form.state.defaultCostCentreId" :none-label="t('…')" />
 * </UFormField>
 */
import { computed } from 'vue';
import { useOrgChoices } from './queries';

const props = withDefaults(defineProps<{
  on?: string;
  legalEntityId?: string | null;
  noneLabel?: string;
  /** Centres already chosen elsewhere (another allocation row), left out. */
  excludeIds?: readonly string[];
}>(), {
  on: '',
  legalEntityId: null,
  noneLabel: undefined,
  excludeIds: () => [],
});

/** The chosen id; empty for none. */
const model = defineModel<string>({ default: '' });

/** A select item cannot carry an empty value, so "none" has a value of its own inside the picker. */
const NONE = 'none';

const choices = useOrgChoices(() => ({ on: props.on, legalEntityId: props.legalEntityId }));
const items = computed(() => {
  const centres = (choices.data?.costCentres ?? [])
    .filter(centre => centre.id === model.value || !props.excludeIds.includes(centre.id))
    .map(centre => ({ value: centre.id, label: `${centre.code} · ${centre.name}` }));
  return props.noneLabel ? [{ value: NONE, label: props.noneLabel }, ...centres] : centres;
});
const selected = computed({
  get: () => model.value || (props.noneLabel ? NONE : ''),
  set: (value: string) => {
    model.value = value === NONE ? '' : value;
  },
});
</script>

<template>
  <USelectMenu
    v-model="selected"
    class="w-full"
    value-key="value"
    :items="items"
    :loading="choices.status === 'loading'"
  />
</template>
