<script setup lang="ts">
/**
 * A unit as a box of the Reorganization planner's chart: its name and type, and what the plan does
 * to it, each change with an icon and a label (added, removed, moved, renamed) besides its colour;
 * a renamed unit says its old name, a moved one its old parent. A unit the plan removes is drawn
 * faint with a dashed edge. Far away the box shows the name and the change icons only. The menu
 * offers the verbs the unit allows (the keyboard twin of dragging; Enter on the chart opens the
 * same choices).
 */
import { computed } from 'vue';
import type { GraphZoom } from '../../../../kernel/visual';
import { CHANGE_ICONS, type PlanNodeData, type PlanVerb, VERB_ICONS } from './planner';

const props = defineProps<{
  data: PlanNodeData;
  zoom: GraphZoom;
  typeLabel: string;
  verbs: readonly PlanVerb[];
  /** The old parent's name, for a moved unit. */
  previousParent: string | null;
}>();
const emit = defineEmits<{ verb: [verb: PlanVerb] }>();

const { t } = useI18n();
const removed = computed(() => props.data.changes.includes('removed'));
const added = computed(() => props.data.changes.includes('added'));
const items = computed(() => [props.verbs.map(verb => ({
  label: t(`huvela.people.movements_reorganizations.planner.verbs.${verb}`),
  icon: VERB_ICONS[verb],
  onSelect: () => emit('verb', verb),
}))]);
</script>

<template>
  <div
    class="flex size-full flex-col justify-center gap-1 rounded-md border px-3 py-2"
    :class="removed
      ? 'border-dashed border-accented bg-muted opacity-70'
      : added ? 'border-2 border-primary bg-default' : 'border-default bg-default'"
  >
    <div class="flex items-start justify-between gap-2">
      <span
        class="truncate font-heading font-medium text-highlighted"
        :class="[zoom === 'far' ? 'text-lg' : '', removed ? 'line-through' : '']"
      >
        {{ data.unit.name }}
      </span>
      <UDropdownMenu
        v-if="zoom !== 'far' && verbs.length > 0"
        :items="items"
      >
        <UButton
          icon="i-lucide-ellipsis"
          color="neutral"
          variant="ghost"
          class="nodrag nopan -my-1 shrink-0"
          tabindex="-1"
          :aria-label="t('huvela.people.movements_reorganizations.planner.menu', { name: data.unit.name })"
        />
      </UDropdownMenu>
    </div>
    <span
      v-if="zoom !== 'far'"
      class="truncate text-xs text-muted"
    >
      {{ typeLabel }}
    </span>
    <div
      v-if="data.changes.length > 0"
      class="flex flex-wrap items-center gap-1"
    >
      <template v-if="zoom === 'far'">
        <UIcon
          v-for="change in data.changes"
          :key="change"
          :name="CHANGE_ICONS[change]"
          class="size-5 text-primary"
          aria-hidden="true"
        />
        <span class="sr-only">{{ data.changes.map((change) => t(`huvela.people.movements_reorganizations.planner.changes.${change}`)).join(', ') }}</span>
      </template>
      <template v-else>
        <UBadge
          v-for="change in data.changes"
          :key="change"
          :icon="CHANGE_ICONS[change]"
          :label="t(`huvela.people.movements_reorganizations.planner.changes.${change}`)"
          :color="change === 'removed' ? 'neutral' : 'primary'"
          variant="subtle"
        />
      </template>
    </div>
    <span
      v-if="zoom === 'near' && data.previousName"
      class="truncate text-xs text-muted"
    >
      {{ t('huvela.people.movements_reorganizations.planner.was_named', { name: data.previousName }) }}
    </span>
    <span
      v-if="zoom === 'near' && previousParent"
      class="truncate text-xs text-muted"
    >
      {{ t('huvela.people.movements_reorganizations.planner.was_under', { name: previousParent }) }}
    </span>
  </div>
</template>
