<script setup lang="ts">
/**
 * Persons an Audience draft names, to add or to leave out. The search finds only Persons inside the
 * author's cover; a Person already named outside it shows as "someone outside your access". Used by
 * `AudiencePicker`.
 */
import { computed, ref } from 'vue';
import { useI18n } from '#imports';
import type { AudiencePerson } from './builder';
import { useAudiencePeopleSearch } from './queries';

defineProps<{
  label: string;
  description: string;
}>();

const persons = defineModel<AudiencePerson[]>({ required: true });
const { t } = useI18n();

const searchText = ref('');
const chosen = ref<string | undefined>(undefined);
const matches = useAudiencePeopleSearch(searchText);
const items = computed(() => (matches.data ?? [])
  .filter(person => !persons.value.some(item => item.personId === person.personId))
  .map(person => ({ value: person.personId, label: person.name ?? '' })));

function add(personId: string | undefined): void {
  const found = (matches.data ?? []).find(person => person.personId === personId);
  if (found) persons.value = [...persons.value, found];
  chosen.value = undefined;
  searchText.value = '';
}

function remove(personId: string): void {
  persons.value = persons.value.filter(person => person.personId !== personId);
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <UFormField
      name="persons"
      :label="label"
      :description="description"
    >
      <USelectMenu
        v-model:search-term="searchText"
        :model-value="chosen"
        class="w-full"
        value-key="value"
        ignore-filter
        :items="items"
        :placeholder="t('huvela.audience.picker.search_people')"
        @update:model-value="(value) => add(value as string | undefined)"
      />
    </UFormField>
    <ul
      v-if="persons.length > 0"
      class="flex flex-col divide-y divide-default rounded-md border border-default"
    >
      <li
        v-for="person in persons"
        :key="person.personId"
        class="flex min-h-12 items-center justify-between gap-2 px-3 py-2"
      >
        <span
          class="text-sm"
          :class="person.name ? 'text-default' : 'text-muted'"
        >
          {{ person.name ?? t('huvela.audience.summary.outside_cover') }}
        </span>
        <ImansIconButton
          icon="i-lucide-x"
          :label="t('huvela.audience.picker.remove_person')"
          @click="remove(person.personId)"
        />
      </li>
    </ul>
  </div>
</template>
