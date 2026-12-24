<script setup lang="ts">
defineProps<{ value: 'cleared' | 'not_cleared' | 'pending' | 'unknown' }>();
const { t } = useI18n();
const colors = { cleared: 'success', not_cleared: 'error', pending: 'warning', unknown: 'neutral' } as const;
const icons = { cleared: 'i-lucide-check', not_cleared: 'i-lucide-x', pending: 'i-lucide-clock', unknown: 'i-lucide-circle-help' } as const;
</script>

<template>
  <UBadge
    :color="colors[value]"
    :icon="icons[value]"
    :label="t(`huvela.safety.authorization.${value}`)"
    variant="subtle"
  />
</template>
