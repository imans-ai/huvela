<script setup lang="ts">
/**
 * The fields that name who answers: an Access Profile (its holders at the Legal Entity), a Person
 * found by name, or an external party named in text, which Huvela never notifies. Used by the
 * responsibility and Organization item forms; the parent form validates them.
 */
import { computed, ref } from 'vue';
import { DEFAULT_PROFILE_KEYS, usePeopleSearch } from '../access';
import { profileLabel } from './types';

defineProps<{ kind: string }>();
const profile = defineModel<string>('profile', { default: '' });
const personId = defineModel<string>('personId', { default: '' });
const external = defineModel<string>('external', { default: '' });

const { t } = useI18n();
const search = ref('');
const people = usePeopleSearch(search);
const profileItems = computed(() => DEFAULT_PROFILE_KEYS.map(key => ({ value: key, label: profileLabel(key, t) })));
const personItems = computed(() => (people.data ?? []).map(match => ({ value: match.personId, label: match.displayName })));
</script>

<template>
  <UFormField
    v-if="kind === 'profile'"
    name="profile"
    :label="t('huvela.agenda.holder.profile')"
    :description="t('huvela.agenda.holder.profile_help')"
    required
  >
    <USelect
      :model-value="DEFAULT_PROFILE_KEYS.find(key => key === profile)"
      class="w-full"
      :items="profileItems"
      @update:model-value="profile = $event ?? ''"
    />
  </UFormField>
  <template v-else-if="kind === 'person'">
    <UFormField
      name="personSearch"
      :label="t('huvela.agenda.holder.person_search')"
    >
      <UInput
        v-model="search"
        class="w-full"
        icon="i-lucide-search"
      />
    </UFormField>
    <UFormField
      name="personId"
      :label="t('huvela.agenda.holder.person')"
      required
    >
      <USelect
        v-model="personId"
        class="w-full"
        :items="personItems"
        :placeholder="t('huvela.agenda.holder.person_placeholder')"
      />
    </UFormField>
  </template>
  <UFormField
    v-else-if="kind === 'external'"
    name="external"
    :label="t('huvela.agenda.holder.external')"
    :description="t('huvela.agenda.holder.external_help')"
    required
  >
    <UInput
      v-model="external"
      class="w-full"
    />
  </UFormField>
</template>
