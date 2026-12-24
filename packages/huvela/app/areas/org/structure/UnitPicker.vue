<script setup lang="ts">
/**
 * Picks an Organisational Unit in the tree as of a date: the unit picker of any screen (a Movement,
 * a Grant scope, a unit's parent). Units restricted to another Legal Entity are left out when
 * `legalEntityId` is given; `disabledIds` greys out the units that cannot be chosen (a unit and
 * its subtree, when choosing its new parent).
 *
 * @example
 * <UFormField name="unitId" :label="t('…')">
 *   <UnitPicker v-model="form.state.unitId" name="unitId" :on="form.state.validFrom" />
 * </UFormField>
 */
import { computed } from 'vue';
import { treeOptions } from './model';
import { useOrgChoices } from './queries';

const props = withDefaults(defineProps<{
  /** The `UFormField` name, for validation messages. */
  name: string;
  /** The date the tree is read on; today when empty. */
  on?: string;
  legalEntityId?: string | null;
  disabledIds?: readonly string[];
  placeholder?: string;
  clearable?: boolean;
}>(), {
  on: '',
  legalEntityId: null,
  disabledIds: () => [],
  placeholder: undefined,
  clearable: false,
});

const model = defineModel<string | null>({ default: null });

const { t } = useI18n();
const choices = useOrgChoices(() => ({ on: props.on, legalEntityId: props.legalEntityId }));
const items = computed(() => treeOptions(choices.data?.units ?? []));
</script>

<template>
  <ImansTreeSelect
    v-model="model"
    class="w-full"
    :name="name"
    :items="items"
    :disabled-values="[...disabledIds]"
    :placeholder="placeholder ?? t('huvela.org.structure.pickers.unit_placeholder')"
    :search-placeholder="t('huvela.org.structure.pickers.search_units')"
    :loading="choices.status === 'loading'"
    :clearable="clearable"
    default-expand-root
  />
</template>
