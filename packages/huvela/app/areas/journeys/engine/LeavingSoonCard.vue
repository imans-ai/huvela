<script setup lang="ts">
/** Home card "Leaving this week" for HR: `DueSoonCard` for the offboardings of the next seven days. */
import DueSoonCard from './DueSoonCard.vue';

withDefaults(defineProps<{ data?: { count: number } | null }>(), { data: null });
</script>

<template>
  <DueSoonCard
    :data="data"
    mode="leaving"
  />
</template>
