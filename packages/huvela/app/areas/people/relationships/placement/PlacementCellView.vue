<script setup lang="ts">
/**
 * A placement column's cell: one line per relationship the viewer may see, the value of `field`
 * (unit, Job, Establishment or manager), or a dash. Wrapped by the four registered cells.
 */
import { computed } from 'vue';
import { type PlacementCell, placementCellsOf, refLabel } from './types';

const props = defineProps<{ value: unknown; field: 'unit' | 'job' | 'establishment' | 'manager' }>();

const { t } = useI18n();
const gone = computed(() => t('huvela.people.relationships_placement.gone'));

function text(cell: PlacementCell): string | null {
  const field = props.field;
  if (field === 'manager') {
    if (!cell.manager) return null;
    return cell.manager.mode === 'explicit' && cell.manager.manager ? refLabel(cell.manager.manager, gone.value) : t('huvela.people.relationships_placement.list.unit_head');
  }
  const ref = cell[field];
  return ref ? refLabel(ref, gone.value) : null;
}

const lines = computed(() => [...new Set(placementCellsOf(props.value).map(text).filter((line): line is string => line !== null))]);
</script>

<template>
  <div class="flex flex-col">
    <span
      v-for="line in lines"
      :key="line"
    >{{ line }}</span>
    <span
      v-if="lines.length === 0"
      class="text-muted"
    >—</span>
  </div>
</template>
