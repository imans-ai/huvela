<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ data?: unknown }>();
const { t, n } = useI18n();
const copy = 'huvela.insights.team';
const headcount = computed(() => {
  const data = props.data;
  return typeof data === 'object' && data !== null && 'headcount' in data && typeof data.headcount === 'number' ? n(data.headcount) : '—';
});
</script>

<template>
  <UCard>
    <ImansSectionHeader :title="t(`${copy}.home`)" />
    <dl class="flex min-h-16 items-center justify-between gap-3">
      <dt>{{ t(`${copy}.tiles.headcount`) }}</dt>
      <dd class="font-semibold tabular-nums">
        {{ headcount }}
      </dd>
    </dl>
    <UButton
      to="/huvela/team/insights"
      color="neutral"
      variant="outline"
    >
      {{ t(`${copy}.open`) }}
    </UButton>
  </UCard>
</template>
