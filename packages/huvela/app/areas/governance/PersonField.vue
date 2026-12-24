<script setup lang="ts">
/**
 * Chooses a Person by typing their name: the people picker, inside the viewer's population. Used by
 * the request, consent and hold forms inside a `UFormField`.
 */
import { computed, ref } from 'vue';
import { usePersonSearch } from './queries';

const model = defineModel<string>({ default: '' });
const text = ref('');
const matches = usePersonSearch(text);
const items = computed(() => (matches.data ?? []).map(person => ({ value: person.personId, label: person.displayName })));
</script>

<template>
  <USelectMenu
    v-model="model"
    v-model:search-term="text"
    class="w-full"
    value-key="value"
    ignore-filter
    :items="items"
  />
</template>
