<script setup lang="ts">
/**
 * Chooses a Standard Scope: the Organization, a Legal Entity, an Establishment or a unit with its
 * descendants. The page passes the choices it may offer, by name; the server still counts only the
 * viewer's population inside the chosen scope.
 */
import { computed } from 'vue';
import type { ScopeOption, StandardScope } from './types';

const props = withDefaults(defineProps<{
  legalEntities?: readonly ScopeOption[];
  establishments?: readonly ScopeOption[];
  units?: readonly ScopeOption[];
  label?: string | null;
}>(), { legalEntities: () => [], establishments: () => [], units: () => [], label: null });

const scope = defineModel<StandardScope>({ required: true });

const { t } = useI18n();

type Kind = Exclude<StandardScope['kind'], 'organization'>;

const encode = (value: StandardScope) => (value.kind === 'organization' ? 'organization' : `${value.kind}:${value.id}`);

function decode(value: string): StandardScope {
  if (value === 'organization') return { kind: 'organization' };
  const [kind, ...rest] = value.split(':') as [Kind, ...string[]];
  return { kind, id: rest.join(':') };
}

const items = computed(() => {
  const groups: { label: string; value: string; type?: 'label' }[][] = [[{ label: t('huvela.analytics.scope.kinds.organization'), value: 'organization' }]];
  const add = (kind: Kind, options: readonly ScopeOption[]) => {
    if (options.length === 0) return;
    groups.push([
      { type: 'label', label: t(`huvela.analytics.scope.groups.${kind}`), value: `group:${kind}` },
      ...options.map(option => ({ label: option.label, value: `${kind}:${option.id}` })),
    ]);
  };
  add('legal_entity', props.legalEntities);
  add('establishment', props.establishments);
  add('unit', props.units);
  return groups;
});

const selected = computed({
  get: () => encode(scope.value),
  set: (value: string) => {
    scope.value = decode(value);
  },
});
</script>

<template>
  <UFormField :label="label ?? t('huvela.analytics.scope.label')">
    <USelectMenu
      v-model="selected"
      :items="items"
      value-key="value"
      :search-input="{ placeholder: t('huvela.analytics.scope.search') }"
      class="w-full @3xl:w-72"
    />
  </UFormField>
</template>
