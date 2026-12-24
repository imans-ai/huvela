<script setup lang="ts">
/** The Establishment column of the people list: today's Establishment of each relationship the viewer may see. */
import PlacementCellView from './PlacementCellView.vue';

defineProps<{ value: unknown; personId: string }>();
</script>

<template>
  <PlacementCellView
    :value="value"
    field="establishment"
  />
</template>
