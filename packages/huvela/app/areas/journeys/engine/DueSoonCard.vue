<script setup lang="ts">
/**
 * Home cards "Starting this week" and "Leaving this week" for HR: how many running onboardings or
 * offboardings have their start date or last day worked in the next seven days, with a link to the
 * board.
 */
import { computed } from 'vue';

const props = withDefaults(defineProps<{ data?: { count: number } | null; mode: 'starting' | 'leaving' }>(), { data: null });
const { t } = useI18n();
const count = computed(() => props.data?.count ?? 0);
</script>

<template>
  <UCard>
    <ImansSectionHeader :title="t(`huvela.journeys.engine.home.${mode}_title`)">
      <template #actions>
        <UButton
          :label="t('huvela.journeys.engine.home.open_board')"
          icon="i-lucide-kanban"
          color="neutral"
          variant="outline"
          to="/huvela/journeys"
        />
      </template>
    </ImansSectionHeader>
    <p class="mt-3 text-sm">
      {{ t(`huvela.journeys.engine.home.${mode}`, { count }, count) }}
    </p>
  </UCard>
</template>
