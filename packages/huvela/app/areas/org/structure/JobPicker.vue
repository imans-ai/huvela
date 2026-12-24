<script setup lang="ts">
/**
 * Picks a Job among those offered on a date and usable for a Legal Entity: the Job picker of any
 * screen. With `functionOnly` it offers only the Jobs a Function may reference.
 *
 * @example
 * <UFormField name="functionJobId" :label="t('…')">
 *   <JobPicker v-model="form.state.functionJobId" function-only :none-label="t('…')" />
 * </UFormField>
 */
import { computed } from 'vue';
import { useOrgChoices } from './queries';

const props = withDefaults(defineProps<{
  on?: string;
  legalEntityId?: string | null;
  functionOnly?: boolean;
  noneLabel?: string;
}>(), {
  on: '',
  legalEntityId: null,
  functionOnly: false,
  noneLabel: undefined,
});

/** The chosen id; empty for none. */
const model = defineModel<string>({ default: '' });

const NONE = 'none';

const choices = useOrgChoices(() => ({ on: props.on, legalEntityId: props.legalEntityId }));
const items = computed(() => {
  const jobs = (choices.data?.jobs ?? [])
    .filter(job => !props.functionOnly || job.usableAsFunction)
    .map(job => ({ value: job.id, label: `${job.title} · ${job.code}` }));
  return props.noneLabel ? [{ value: NONE, label: props.noneLabel }, ...jobs] : jobs;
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
