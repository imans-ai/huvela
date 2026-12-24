<script setup lang="ts">
/** The manager column of the people list: the named manager of each relationship the viewer may see, or "head of the unit". */
import PlacementCellView from './PlacementCellView.vue';

defineProps<{ value: unknown; personId: string }>();
</script>

<template>
  <PlacementCellView
    :value="value"
    field="manager"
  />
</template>
