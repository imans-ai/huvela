<script setup lang="ts">
/**
 * A unit as a box of the org chart canvas: its name, its head (an Acting Manager labelled beside a
 * vacant or absent holder, whom a vacant headship resolves to) and how many people it shows. What it
 * says depends on how near the viewer is: far, the name; mid, the name and the head; near, every
 * fact. A restricted head is a placeholder, never a gap.
 */
import { computed } from 'vue';
import type { GraphZoom } from '../../../kernel/visual';
import { type ChartSlot, type ChartUnit, headcountOf } from './types';

const props = defineProps<{
  unit: ChartUnit;
  zoom: GraphZoom;
}>();

const { t } = useI18n();
const slotName = (slot: ChartSlot | null): string | null => {
  if (slot === null) return null;
  return slot.kind === 'person' ? slot.name : t('huvela.people.directory.restricted.name');
};
const headLine = computed(() => {
  const head = slotName(props.unit.head);
  if (head) return `${t('huvela.people.directory.chart.head')}: ${head}`;
  const managed = slotName(props.unit.inheritedManager);
  return managed ? `${t('huvela.people.directory.chart.managed_by')}: ${managed}` : null;
});
const actingLine = computed(() => {
  const acting = slotName(props.unit.acting);
  return acting ? `${t('huvela.people.directory.chart.acting')}: ${acting}` : null;
});
</script>

<template>
  <div class="flex size-full flex-col justify-center gap-1 rounded-md border border-default bg-default px-3 py-2">
    <span
      class="truncate font-heading font-medium text-highlighted"
      :class="zoom === 'far' ? 'text-lg' : ''"
    >
      {{ unit.name }}
    </span>
    <template v-if="zoom !== 'far'">
      <span
        v-if="unit.vacant && !unit.acting"
        class="flex items-center gap-1 text-xs text-warning"
      >
        <UIcon
          name="i-lucide-user-round-x"
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        <span class="truncate">{{ t('huvela.people.directory.chart.vacant') }}</span>
      </span>
      <span
        v-if="headLine"
        class="truncate text-xs text-muted"
      >
        {{ headLine }}
      </span>
      <span
        v-if="actingLine"
        class="truncate text-xs text-muted"
      >
        <template v-if="unit.head">{{ t('huvela.people.directory.chart.away') }} · </template>{{ actingLine }}
      </span>
    </template>
    <span
      v-if="zoom === 'near'"
      class="truncate text-xs text-muted"
    >
      {{ t('huvela.people.directory.chart.people_count', { count: headcountOf(unit) }, headcountOf(unit)) }}<template v-if="unit.childCount > 0"> · {{ t('huvela.people.directory.chart.units_count', { count: unit.childCount }, unit.childCount) }}</template>
    </span>
  </div>
</template>
