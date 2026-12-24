<script setup lang="ts">
/**
 * Mentions of people: Persons only, found by name among those who can see the content, at most ten,
 * no mass mention. The chosen people are listed under the text box; each can be taken back. Results
 * come as a list of buttons, so the keyboard reaches every one.
 */
import { ref, watch } from 'vue';
import { bylineName } from '../publications/labels';
import type { PersonLabel } from '../publications/types';
import { useMentionSearch } from './queries';

const props = defineProps<{ publicationId?: string | null; spaceId?: string | null }>();
const chosen = defineModel<PersonLabel[]>({ default: () => [] });
const { t } = useI18n();
const search = useMentionSearch();
const term = ref('');
const results = ref<readonly PersonLabel[]>([]);
const MAX = 10;
let asked = 0;

watch(term, async (text) => {
  const ticket = ++asked;
  const found = text.trim().length < 2 ? [] : await search({ text, publicationId: props.publicationId ?? null, spaceId: props.spaceId ?? null });
  if (ticket === asked) results.value = found.filter(person => !chosen.value.some(item => item.personId === person.personId));
});

function add(person: PersonLabel) {
  if (chosen.value.length >= MAX) return;
  chosen.value = [...chosen.value, person];
  term.value = '';
  results.value = [];
}

function remove(person: PersonLabel) {
  chosen.value = chosen.value.filter(item => item.personId !== person.personId);
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <UInput
      v-model="term"
      icon="i-lucide-at-sign"
      class="w-full"
      :placeholder="t('huvela.intranet.interactions.mentions.search')"
      :aria-label="t('huvela.intranet.interactions.mentions.search')"
      :disabled="chosen.length >= MAX"
    />
    <ul
      v-if="results.length > 0"
      class="flex flex-wrap gap-2"
      :aria-label="t('huvela.intranet.interactions.mentions.results')"
    >
      <li
        v-for="person in results"
        :key="person.personId"
      >
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-user-plus"
          :label="bylineName(person, t) ?? ''"
          @click="add(person)"
        />
      </li>
    </ul>
    <ul
      v-if="chosen.length > 0"
      class="flex flex-wrap gap-2"
      :aria-label="t('huvela.intranet.interactions.mentions.chosen')"
    >
      <li
        v-for="person in chosen"
        :key="person.personId"
      >
        <UButton
          color="neutral"
          variant="soft"
          trailing-icon="i-lucide-x"
          :label="bylineName(person, t) ?? ''"
          :aria-label="t('huvela.intranet.interactions.mentions.remove', { name: bylineName(person, t) ?? '' })"
          @click="remove(person)"
        />
      </li>
    </ul>
  </div>
</template>
