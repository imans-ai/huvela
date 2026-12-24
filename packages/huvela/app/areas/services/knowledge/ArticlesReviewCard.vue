<script setup lang="ts">
import { KEY } from './queries';

const props = defineProps<{ data: unknown }>();
const { t } = useI18n();
const count = computed(() => Number((props.data as { count?: number } | null)?.count ?? 0));
</script>

<template>
  <UCard>
    <h2 class="font-heading font-medium">
      {{ t(`${KEY}.review`) }}
    </h2>
    <p class="text-sm text-muted">
      {{ t(`${KEY}.review_count`, count) }}
    </p>
    <UButton
      to="/huvela/services/articles?review=1"
      variant="link"
      :label="t(`${KEY}.open_review`)"
    />
  </UCard>
</template>
