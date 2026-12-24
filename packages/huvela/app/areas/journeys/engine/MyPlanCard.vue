<script setup lang="ts">
/** Home card "My plan": how many of my Journeys are open and how many of their Tasks are mine, with a link to my journey. */
import { computed } from 'vue';

const props = withDefaults(defineProps<{ data?: { journeys: number; tasks: number } | null }>(), { data: null });
const { t } = useI18n();
const counts = computed(() => props.data ?? { journeys: 0, tasks: 0 });
</script>

<template>
  <UCard>
    <ImansSectionHeader :title="t('huvela.journeys.engine.home.my_plan')">
      <template #actions>
        <UButton
          :label="t('huvela.journeys.engine.home.open_plan')"
          icon="i-lucide-route"
          color="neutral"
          variant="outline"
          to="/huvela/me/journey"
        />
      </template>
    </ImansSectionHeader>
    <p class="mt-3 text-sm">
      {{ t('huvela.journeys.engine.home.my_tasks', { count: counts.tasks }, counts.tasks) }}
    </p>
  </UCard>
</template>
