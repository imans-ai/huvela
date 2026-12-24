<script setup lang="ts">
/** Home card "Starting this week" for HR: `DueSoonCard` for the onboardings of the next seven days. */
import DueSoonCard from './DueSoonCard.vue';

withDefaults(defineProps<{ data?: { count: number } | null }>(), { data: null });
</script>

<template>
  <DueSoonCard
    :data="data"
    mode="starting"
  />
</template>
