<script setup lang="ts">
/**
 * The unit tree as a flat list of indented rows (the App Shell's rule for tree controls), with the
 * WAI-ARIA tree pattern: one row in the tab order, arrow keys to move, Right and Left to open and
 * close, Home and End, Enter or Space to select. A search shows the matching units with their
 * ancestors. Each row shows the unit's type, its Legal Entity when it is restricted to one, and a
 * marker when a change is already recorded for a later date.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { type UnitNode, ancestorsOf, initiallyExpanded, visibleRows } from './model';

const props = defineProps<{
  units: readonly UnitNode[];
  search: string;
  /** The label of each unit type, by code. */
  typeLabels: Readonly<Record<string, string>>;
}>();
const selected = defineModel<string | null>('selected', { default: null });

const { t, locale } = useI18n();
const expanded = ref<Set<string>>(initiallyExpanded(props.units));
const rows = computed(() => visibleRows(props.units, expanded.value, props.search));
const focused = ref<string | null>(null);
const list = ref<HTMLElement | null>(null);
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));

watch(() => props.units, (units) => {
  const next = new Set([...expanded.value].filter(id => units.some(unit => unit.id === id)));
  if (next.size === 0) for (const id of initiallyExpanded(units)) next.add(id);
  if (selected.value) for (const id of ancestorsOf(units, selected.value)) next.add(id);
  expanded.value = next;
});

const subtitle = (node: UnitNode) => [
  props.typeLabels[node.typeCode] ?? node.typeCode,
  node.childCount > 0 ? t('huvela.org.structure.units.child_count', { count: node.childCount }, node.childCount) : null,
].filter(Boolean).join(' · ');

const tabStop = computed(() => {
  const ids = rows.value.map(row => row.node.id);
  if (focused.value && ids.includes(focused.value)) return focused.value;
  if (selected.value && ids.includes(selected.value)) return selected.value;
  return ids[0] ?? null;
});

function toggle(id: string, open?: boolean) {
  const next = new Set(expanded.value);
  if (open ?? !next.has(id)) next.add(id);
  else next.delete(id);
  expanded.value = next;
}

async function focusRow(id: string | undefined) {
  if (!id) return;
  focused.value = id;
  await nextTick();
  list.value?.querySelector<HTMLElement>(`[data-unit="${id}"]`)?.focus();
}

function onKey(event: KeyboardEvent, row: (typeof rows.value)[number]) {
  const ids = rows.value.map(item => item.node.id);
  const index = ids.indexOf(row.node.id);
  const hasChildren = row.node.childCount > 0;
  switch (event.key) {
    case 'ArrowDown':
      void focusRow(ids[index + 1]);
      break;
    case 'ArrowUp':
      void focusRow(ids[index - 1]);
      break;
    case 'Home':
      void focusRow(ids[0]);
      break;
    case 'End':
      void focusRow(ids.at(-1));
      break;
    case 'ArrowRight':
      if (hasChildren && !row.expanded) toggle(row.node.id, true);
      else if (hasChildren) void focusRow(ids[index + 1]);
      break;
    case 'ArrowLeft':
      if (hasChildren && row.expanded && props.search.trim() === '') toggle(row.node.id, false);
      else if (row.node.parentId) void focusRow(row.node.parentId);
      break;
    case 'Enter':
    case ' ':
      selected.value = row.node.id;
      break;
    default:
      return;
  }
  event.preventDefault();
}
</script>

<template>
  <ul
    ref="list"
    role="tree"
    :aria-label="t('huvela.org.structure.units.tree_label')"
    class="flex flex-col"
  >
    <li
      v-for="row in rows"
      :key="row.node.id"
      role="treeitem"
      :data-unit="row.node.id"
      :aria-level="row.node.depth + 1"
      :aria-expanded="row.node.childCount > 0 ? row.expanded : undefined"
      :aria-selected="selected === row.node.id"
      :tabindex="tabStop === row.node.id ? 0 : -1"
      class="flex min-h-12 cursor-pointer items-center gap-2 rounded-md py-1.5 pe-2 outline-none focus-visible:ring-2 focus-visible:ring-primary"
      :class="selected === row.node.id ? 'bg-elevated' : 'hover:bg-muted'"
      :style="{ paddingInlineStart: `${row.node.depth * 1.25 + 0.25}rem` }"
      @click="selected = row.node.id"
      @focus="focused = row.node.id"
      @keydown="onKey($event, row)"
    >
      <UButton
        v-if="row.node.childCount > 0"
        :icon="row.expanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
        :aria-label="row.expanded ? t('huvela.org.structure.units.collapse', { name: row.node.name }) : t('huvela.org.structure.units.expand', { name: row.node.name })"
        color="neutral"
        variant="ghost"
        tabindex="-1"
        @click.stop="toggle(row.node.id)"
      />
      <span
        v-else
        class="inline-block w-8 shrink-0"
        aria-hidden="true"
      />
      <div class="flex min-w-0 flex-1 flex-col">
        <span
          class="truncate"
          :class="row.match ? 'font-semibold text-highlighted' : 'font-medium text-highlighted'"
        >
          {{ row.node.name }}
        </span>
        <span class="truncate text-xs text-muted">
          {{ subtitle(row.node) }}
        </span>
      </div>
      <UBadge
        v-if="row.node.legalEntityName"
        :label="row.node.legalEntityName"
        color="neutral"
        variant="subtle"
        class="hidden @md:inline-flex"
      />
      <UTooltip
        v-if="row.node.nextChangeOn"
        :text="t('huvela.org.structure.units.changes_on', { date: formatDate(row.node.nextChangeOn) })"
      >
        <UIcon
          name="i-lucide-calendar-clock"
          class="size-4 shrink-0 text-info"
          :aria-label="t('huvela.org.structure.units.changes_on', { date: formatDate(row.node.nextChangeOn) })"
        />
      </UTooltip>
    </li>
  </ul>
</template>
