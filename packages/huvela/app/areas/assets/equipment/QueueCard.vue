<script setup lang="ts">
/**
 * Home card "My queue" for Custodians: how many items wait to be provided, returned, or looked at
 * after an occurrence, with a link to the queue.
 */
import { computed } from 'vue';

const props = withDefaults(defineProps<{ data?: { provide: number; returns: number; occurrences: number } | null }>(), { data: null });
const { t } = useI18n();
const counts = computed(() => props.data ?? { provide: 0, returns: 0, occurrences: 0 });
</script>

<template>
  <UCard>
    <ImansSectionHeader :title="t('huvela.assets.equipment.home.title')">
      <template #actions>
        <UButton
          :label="t('huvela.assets.equipment.home.open')"
          icon="i-lucide-list-checks"
          color="neutral"
          variant="outline"
          to="/huvela/assets"
        />
      </template>
    </ImansSectionHeader>
    <ul
      role="list"
      class="mt-3 flex flex-col gap-1 text-sm"
    >
      <li>{{ t('huvela.assets.equipment.home.provide', { count: counts.provide }, counts.provide) }}</li>
      <li>{{ t('huvela.assets.equipment.home.returns', { count: counts.returns }, counts.returns) }}</li>
      <li>{{ t('huvela.assets.equipment.home.occurrences', { count: counts.occurrences }, counts.occurrences) }}</li>
    </ul>
  </UCard>
</template>
