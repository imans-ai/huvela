<script setup lang="ts">
/**
 * Home's card of a demo Organization: the demo is seen through personas (an employee, a manager, HR
 * and so on), because the signed-in user has no access to people's data on their own. It lists the
 * personas and the way back to oneself; a change reloads what the app shows.
 */
import { computed } from 'vue';
import PersonaList from './PersonaList.vue';

const props = withDefaults(defineProps<{ data?: { personas: { key: string; name: string; current: boolean }[] } | null }>(), { data: null });

const { t } = useI18n();
const personas = computed(() => props.data?.personas ?? []);

async function changed() {
  await reloadNuxtApp({ ttl: 0 });
}
</script>

<template>
  <UCard
    v-if="personas.length > 0"
    id="demo-personas"
  >
    <ImansSectionHeader
      :title="t('huvela.access.home.personas.title')"
      :description="t('huvela.access.home.personas.description')"
    />
    <PersonaList
      :personas="personas"
      @changed="changed"
    />
  </UCard>
</template>
