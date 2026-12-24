<script setup lang="ts">
/**
 * Picks an External Party holding one of `roles` (any role when empty), among the active ones.
 * Optional unless `required`: "none" is then a choice of its own, since a select item cannot carry
 * an empty value.
 *
 * @example
 * <ExternalPartyPicker v-model="form.state.externalPartyId" name="externalPartyId" :roles="['agency', 'provider']" :label="t('…')" />
 */
import { computed } from 'vue';
import { useExternalParties } from './queries';
import type { ExternalPartyRole } from './types';

const props = withDefaults(defineProps<{
  name: string;
  label: string;
  roles?: readonly ExternalPartyRole[];
  description?: string;
  required?: boolean;
}>(), {
  roles: () => [],
  description: undefined,
  required: false,
});

/** The chosen party's id; empty for none. */
const model = defineModel<string>({ default: '' });

const { t } = useI18n();
const NONE = 'none';

const parties = useExternalParties({ text: '', role: null, includeArchived: false });
const offered = computed(() => (parties.data?.parties ?? [])
  .filter(party => party.type === 'organization')
  .filter(party => props.roles.length === 0 || party.roles.some(role => props.roles.includes(role))));
const items = computed(() => [
  ...(props.required ? [] : [{ value: NONE, label: t('huvela.people.relationships_external.engagement.none') }]),
  ...offered.value.map(party => ({ value: party.id, label: party.name })),
]);
const selected = computed({
  get: () => model.value || (props.required ? '' : NONE),
  set: (value: string) => {
    model.value = value === NONE ? '' : value;
  },
});
</script>

<template>
  <UFormField
    :name="name"
    :label="label"
    :description="description"
    :required="required"
    :help="parties.data && offered.length === 0 ? t('huvela.people.relationships_external.parties.picker.none') : undefined"
  >
    <USelect
      v-model="selected"
      class="w-full"
      :items="items"
      :placeholder="t('huvela.people.relationships_external.parties.picker.placeholder')"
    />
  </UFormField>
</template>
