<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ data?: unknown }>();
const { t, n } = useI18n();
const copy = 'huvela.insights.workforce';
const data = computed(() => typeof props.data === 'object' && props.data !== null ? props.data as Record<string, unknown> : {});
const display = (value: unknown) => typeof value === 'string' ? n(Number(value)) : '—';
</script>

<template>
  <UCard>
    <ImansSectionHeader :title="t(`${copy}.card`)" />
    <dl class="my-3 grid grid-cols-2 gap-3">
      <div>
        <dt>{{ t(`${copy}.buckets.plan`) }}</dt>
        <dd class="font-semibold tabular-nums">
          {{ display(data.planned) }} {{ t(`${copy}.fte`) }}
        </dd>
      </div>
      <div>
        <dt>{{ t(`${copy}.buckets.actual`) }}</dt>
        <dd class="font-semibold tabular-nums">
          {{ display(data.actual) }} {{ t(`${copy}.fte`) }}
        </dd>
      </div>
    </dl>
    <UButton
      v-if="data.canOpen"
      to="/huvela/insights/workforce"
      color="neutral"
      variant="outline"
    >
      {{ t(`${copy}.open`) }}
    </UButton>
  </UCard>
</template>
