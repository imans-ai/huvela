<script setup lang="ts">
/** The Legal Entity column of the people list: the entities of the relationships the viewer may see. */
import { computed } from 'vue';
import { cellsOf } from './types';

const props = defineProps<{ value: unknown; personId: string }>();

const names = computed(() => [...new Set(cellsOf(props.value).map(cell => cell.legalEntity))]);
</script>

<template>
  <span :class="names.length === 0 ? 'text-muted' : undefined">{{ names.length > 0 ? names.join(' · ') : '—' }}</span>
</template>
