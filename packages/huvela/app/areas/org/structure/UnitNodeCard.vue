<script setup lang="ts">
/**
 * A unit as a box of the structure chart: its type, its head (an Acting Manager labelled beside a
 * vacant or absent holder), headcount, open positions when the data carries them, and a marker when
 * a change is already recorded for a later date. What it says depends on how near the viewer is:
 * far, the name; mid, the type and the head; near, every fact. Who heads the unit comes from
 * another area (`registerUnitSummary`); when the viewer may not read it the box says so, never
 * leaving a gap. The menu offers the details and "Move to…", the keyboard twin of dragging.
 */
import { computed } from 'vue';
import type { GraphZoom } from '../../../kernel/visual';
import type { UnitNodeData, UnitPerson } from './graph';

const props = defineProps<{
  data: UnitNodeData;
  zoom: GraphZoom;
  typeLabel: string;
  /** `loading` while the summaries are read, `hidden` when the viewer may not read them. */
  people: 'loading' | 'known' | 'hidden';
  canManage: boolean;
  /** Already formatted: the date of the next recorded change. */
  nextChange: string | null;
}>();
const emit = defineEmits<{ select: []; move: [] }>();

const { t } = useI18n();
const summary = computed(() => props.data.summary);
const nameOf = (person: UnitPerson | null): string | null => {
  if (person === null) return null;
  return person.kind === 'person' ? person.name : t('huvela.org.structure.units.card.restricted');
};
const headName = computed(() => nameOf(summary.value?.head ?? null));
const actingName = computed(() => nameOf(summary.value?.acting ?? null));

const items = computed(() => [
  [{ label: t('huvela.org.structure.units.card.open'), icon: 'i-lucide-panel-right-open', onSelect: () => emit('select') }],
  ...(props.canManage ? [[{ label: t('huvela.org.structure.units.card.move'), icon: 'i-lucide-move', onSelect: () => emit('move') }]] : []),
]);
</script>

<template>
  <div class="flex size-full flex-col justify-center gap-1 rounded-md border border-default bg-default px-3 py-2">
    <div class="flex items-start justify-between gap-2">
      <span
        class="truncate font-heading font-medium text-highlighted"
        :class="zoom === 'far' ? 'text-lg' : ''"
      >
        {{ data.unit.name }}
      </span>
      <UDropdownMenu
        v-if="zoom !== 'far'"
        :items="items"
      >
        <UButton
          icon="i-lucide-ellipsis"
          color="neutral"
          variant="ghost"
          class="nodrag nopan -my-1 shrink-0"
          tabindex="-1"
          :aria-label="t('huvela.org.structure.units.card.menu', { name: data.unit.name })"
        />
      </UDropdownMenu>
    </div>
    <template v-if="zoom !== 'far'">
      <span class="truncate text-xs text-muted">
        {{ typeLabel }}
      </span>
      <USkeleton
        v-if="people === 'loading'"
        class="h-4 w-3/4"
      />
      <span
        v-else-if="people === 'hidden' || !summary"
        class="truncate text-xs text-muted"
        :title="t('huvela.org.structure.units.card.unknown_reason')"
      >
        {{ t('huvela.org.structure.units.card.unknown') }}
      </span>
      <template v-else>
        <span
          v-if="summary.vacant && !summary.acting"
          class="flex items-center gap-1 text-xs text-warning"
        >
          <UIcon
            name="i-lucide-user-round-x"
            class="size-4 shrink-0"
            aria-hidden="true"
          />
          <span class="truncate">{{ t('huvela.org.structure.units.card.vacant') }}</span>
        </span>
        <span
          v-if="headName"
          class="truncate text-xs text-muted"
        >
          {{ t('huvela.org.structure.units.card.head') }}: {{ headName }}
        </span>
        <span
          v-if="actingName"
          class="truncate text-xs text-muted"
        >
          <template v-if="summary.head">{{ t('huvela.org.structure.units.card.away') }} · </template>{{ t('huvela.org.structure.units.card.acting') }}: {{ actingName }}
        </span>
        <span
          v-if="zoom === 'near'"
          class="truncate text-xs text-muted"
        >
          {{ t('huvela.org.structure.units.card.people', { count: summary.headcount }, summary.headcount) }}<template v-if="summary.openPositions !== undefined"> · {{ t('huvela.org.structure.units.card.open_positions', { count: summary.openPositions }, summary.openPositions) }}</template>
        </span>
      </template>
    </template>
    <span
      v-if="nextChange && zoom !== 'far'"
      class="flex items-center gap-1 text-xs text-info"
    >
      <UIcon
        name="i-lucide-calendar-clock"
        class="size-4 shrink-0"
        aria-hidden="true"
      />
      <span class="truncate">{{ nextChange }}</span>
    </span>
  </div>
</template>
