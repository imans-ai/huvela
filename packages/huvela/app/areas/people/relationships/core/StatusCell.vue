<script setup lang="ts">
/**
 * The status column of the people list: one badge per relationship the viewer may see, with its
 * Legal Entity when the Person has more than one, so two contracts read at a glance.
 */
import { computed } from 'vue';
import { STATE_COLORS, cellsOf } from './types';

const props = defineProps<{ value: unknown; personId: string }>();

const { t } = useI18n();
const cells = computed(() => cellsOf(props.value).filter(cell => cell.state !== null));
</script>

<template>
  <div class="flex flex-wrap gap-1">
    <UBadge
      v-for="cell in cells"
      :key="cell.relationshipId"
      :label="cells.length > 1 ? t('huvela.people.relationships_core.list.state_at', { state: t(`huvela.people.relationships_core.states.${cell.state}`), entity: cell.legalEntity }) : t(`huvela.people.relationships_core.states.${cell.state}`)"
      :color="STATE_COLORS[cell.state!]"
      variant="subtle"
    />
    <span
      v-if="cells.length === 0"
      class="text-muted"
    >—</span>
  </div>
</template>
