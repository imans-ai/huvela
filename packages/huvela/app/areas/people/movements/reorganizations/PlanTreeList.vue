<script setup lang="ts">
/**
 * The planner's chart as an indented list, the canvas's twin behind its list toggle: every unit in
 * tree order with what the plan does to it (icon and label), and the same menu of verbs as on the
 * canvas, so every canvas verb works from the keyboard and a screen reader.
 */
import { computed } from 'vue';
import { CHANGE_ICONS, type PlanGraph, type PlanVerb, VERB_ICONS, treeOrder } from './planner';

const props = defineProps<{
  graph: PlanGraph;
  selected: string | null;
  verbsOf: (unitId: string) => readonly PlanVerb[];
}>();
const emit = defineEmits<{ select: [unitId: string]; verb: [payload: { unitId: string; verb: PlanVerb }] }>();

const { t } = useI18n();
const prefix = 'huvela.people.movements_reorganizations.planner';
const rows = computed(() => treeOrder(props.graph, node => node.data.unit.name));
const menuOf = (unitId: string) => [props.verbsOf(unitId).map(verb => ({
  label: t(`${prefix}.verbs.${verb}`),
  icon: VERB_ICONS[verb],
  onSelect: () => emit('verb', { unitId, verb }),
}))];
</script>

<template>
  <ul
    class="flex flex-col"
    :aria-label="t(`${prefix}.tree_label`)"
  >
    <li
      v-for="row in rows"
      :key="row.node.id"
      class="flex min-h-11 items-center gap-2 border-b border-default py-1 last:border-b-0"
      :style="{ paddingInlineStart: `${row.depth * 1.25}rem` }"
    >
      <button
        type="button"
        class="flex min-w-0 flex-1 flex-wrap items-center gap-2 rounded-sm py-1 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary"
        :aria-current="selected === row.node.id ? 'true' : undefined"
        @click="emit('select', row.node.id)"
      >
        <span
          class="font-medium"
          :class="row.node.data.changes.includes('removed') ? 'text-muted line-through' : 'text-highlighted'"
        >{{ row.node.data.unit.name }}</span>
        <UBadge
          v-for="change in row.node.data.changes"
          :key="change"
          :icon="CHANGE_ICONS[change]"
          :label="t(`${prefix}.changes.${change}`)"
          :color="change === 'removed' ? 'neutral' : 'primary'"
          variant="subtle"
        />
        <span
          v-if="row.node.data.previousName"
          class="text-xs text-muted"
        >{{ t(`${prefix}.was_named`, { name: row.node.data.previousName }) }}</span>
      </button>
      <UDropdownMenu
        v-if="verbsOf(row.node.id).length > 0"
        :items="menuOf(row.node.id)"
      >
        <UButton
          icon="i-lucide-ellipsis"
          color="neutral"
          variant="ghost"
          :aria-label="t(`${prefix}.menu`, { name: row.node.data.unit.name })"
        />
      </UDropdownMenu>
    </li>
  </ul>
</template>
