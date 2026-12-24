<script setup lang="ts">
/**
 * Picks the Contract Coordinator of a contractor or an external worker: a relationship of the
 * same Legal Entity, of an employment kind, in force today, found by name.
 */
import { computed, ref } from 'vue';
import { useCoordinatorChoices } from './queries';

const props = defineProps<{ name: string; label: string; legalEntityId: string }>();

/** The chosen relationship's id. */
const model = defineModel<string>({ default: '' });

const { t } = useI18n();
const searchText = ref('');
const choices = useCoordinatorChoices(() => props.legalEntityId, searchText);
const items = computed(() => (choices.data ?? []).map(choice => ({ value: choice.relationshipId, label: choice.name })));
</script>

<template>
  <UFormField
    :name="name"
    :label="label"
    :description="t('huvela.people.relationships_external.engagement.coordinator_help')"
    required
  >
    <USelectMenu
      v-model="model"
      v-model:search-term="searchText"
      class="w-full"
      value-key="value"
      ignore-filter
      :items="items"
      :disabled="!legalEntityId"
      :placeholder="t('huvela.people.relationships_external.draft.coordinator_placeholder')"
    >
      <template #empty>
        {{ t('huvela.people.relationships_external.draft.coordinator_none') }}
      </template>
    </USelectMenu>
  </UFormField>
</template>
