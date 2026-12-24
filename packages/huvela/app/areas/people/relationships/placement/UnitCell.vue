<script setup lang="ts">
/** The unit column of the people list: today's unit of each relationship the viewer may see. */
import PlacementCellView from './PlacementCellView.vue';

defineProps<{ value: unknown; personId: string }>();
</script>

<template>
  <PlacementCellView
    :value="value"
    field="unit"
  />
</template>
