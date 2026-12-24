<script setup lang="ts">
/**
 * The search box: one text field that opens the search page, which asks every source. On the search
 * page it shows the text searched; elsewhere (Home) it starts empty.
 */
import { ref, watch } from 'vue';

const props = withDefaults(defineProps<{ initial?: string }>(), { initial: '' });

const { t } = useI18n();
const text = ref(props.initial);
watch(() => props.initial, (value) => {
  text.value = value;
});

async function submit() {
  const typed = text.value.trim();
  await navigateTo({ path: '/huvela/search', query: typed === '' ? {} : { q: typed } });
}
</script>

<template>
  <form
    role="search"
    class="flex flex-col gap-2 @md:flex-row"
    @submit.prevent="submit"
  >
    <UInput
      v-model="text"
      type="search"
      icon="i-lucide-search"
      class="min-w-0 flex-1"
      :placeholder="t('huvela.nav.search.placeholder')"
      :aria-label="t('huvela.nav.search.label')"
      maxlength="100"
    />
    <UButton
      type="submit"
      :label="t('huvela.nav.search.submit')"
      icon="i-lucide-search"
    />
  </form>
</template>
