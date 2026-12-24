<script setup lang="ts">
/**
 * The journey card of a holder: the everyday name, the Job and the unit, nothing else.
 */
import type { HolderCard } from './types';

defineProps<{ holder: HolderCard | null }>();
const { t } = useI18n();
</script>

<template>
  <div class="flex min-w-0 flex-col">
    <span class="truncate font-medium text-highlighted">{{ holder?.name ?? t('huvela.assets.equipment.holder.unknown') }}</span>
    <span
      v-if="holder && (holder.jobTitle || holder.unitName)"
      class="truncate text-sm text-muted"
    >{{ [holder.jobTitle, holder.unitName].filter(Boolean).join(' · ') }}</span>
  </div>
</template>
