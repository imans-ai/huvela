<script setup lang="ts">
/** The Job column of the people list: today's Job of each relationship the viewer may see. */
import PlacementCellView from './PlacementCellView.vue';

defineProps<{ value: unknown; personId: string }>();
</script>

<template>
  <PlacementCellView
    :value="value"
    field="job"
  />
</template>
