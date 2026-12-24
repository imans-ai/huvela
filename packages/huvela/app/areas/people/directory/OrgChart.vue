<script setup lang="ts">
/**
 * The org chart: a picture of the organisation. The units view (the default) draws each unit with
 * its head, the Acting Manager labelled beside a vacant or absent holder, whom a vacant headship
 * resolves to, and its headcount; the people view draws reporting lines, with dotted-line managers
 * as dashed edges and a restricted person as a placeholder. Both are read as of a date
 * (`v-model:date`, kept in the address by the page): the scrubber redraws the chart for that date
 * and the page says which date it shows.
 *
 * - **Lazy.** A box with sub-units or reports not loaded shows "+n"; asking for them reads the chart
 *   again with that box as the root, and the window merges into the picture.
 * - **List twin.** The tree of units (the tree-view pattern) or the list of reporting lines carries
 *   the same facts, beside the canvas behind a toggle, and is the keyboard and screen reader path.
 *   Selection is shared.
 * - **Phone.** Under `@3xl` there is no canvas: a focus card shows the box with its parent above
 *   and its children below, and a tap focuses a box. The list twin is one tap away.
 * - **Search** (the page's person picker) arrives as `personId`: the chart focuses the box and
 *   highlights its path to the top of what is drawn.
 */
import { createReusableTemplate, useElementSize } from '@vueuse/core';
import { computed, nextTick, ref, shallowReactive, watch } from 'vue';
import { type HuvelaQuery, HuvelaRegion, type RegionStatus, useScreensFetch, watchScreenData } from '../../../kernel/screens';
import { AsOfScrubber, GraphCanvas, tickRange, useAsOfScrubberCopy, useGraphCanvasCopy } from '../../../kernel/visual';
import ChartFocusCard from './ChartFocusCard.vue';
import OrgChartPersonCard from './OrgChartPersonCard.vue';
import OrgChartSlot from './OrgChartSlot.vue';
import OrgChartUnitCard from './OrgChartUnitCard.vue';
import { changeTicks, mergeReports, reportsGraph, unitGraph } from './chart-graph';
import { useOrgChart } from './queries';
import { type ChartEdge, type ChartUnit, type OrgChartMode, type OrgChartView, type ReportNode, childrenOf, headcountOf, rootsOf } from './types';

const props = withDefaults(defineProps<{
  rootUnitId?: string | null;
  personId?: string | null;
  dottedLines?: boolean;
  view?: OrgChartMode;
}>(), {
  rootUnitId: null,
  personId: null,
  dottedLines: false,
  view: 'units',
});
/** The date the chart is read at (`YYYY-MM-DD`); empty for today. */
const date = defineModel<string>('date', { default: '' });
const emit = defineEmits<{ navigate: [unitId: string] }>();

const { t, locale } = useI18n();
const fetcher = useScreensFetch();
const chart = useOrgChart(() => ({
  rootUnitId: props.rootUnitId,
  personId: props.rootUnitId ? null : props.personId,
  depth: props.view === 'people' ? 2 : 1,
  dottedLines: props.dottedLines,
  date: date.value || null,
  view: props.view,
}));

// ---- the last chart of this view stays on screen while the next date loads, so that scrubbing never blanks the page

const shown = ref<OrgChartView | null>(null);
watchScreenData(() => chart.data, (data) => {
  if (data) shown.value = data;
});
const stale = computed(() => chart.status === 'loading' && shown.value !== null && shown.value.view === props.view);
const current = computed<OrgChartView | undefined>(() => (stale.value ? shown.value ?? undefined : chart.data));
const region: HuvelaQuery<OrgChartView> = {
  get data() {
    return current.value;
  },
  get status(): RegionStatus {
    return stale.value ? 'ready' : chart.status;
  },
  get message() {
    return chart.message;
  },
  refresh: () => chart.refresh(),
};

// ---- lazy windows

/** Sub-units loaded on demand, by parent. */
const loaded = shallowReactive(new Map<string, ChartUnit[]>());
const expanded = shallowReactive(new Set<string>());
const loading = shallowReactive(new Set<string>());
const showPeople = shallowReactive(new Set<string>());
/** Reporting lines loaded on demand, by the person they were asked for. */
const loadedReports = shallowReactive(new Map<string, { nodes: readonly ReportNode[]; dotted: readonly ChartEdge[] }>());
const failed = ref<string | null>(null);

watchScreenData(() => chart.data, (data) => {
  loaded.clear();
  expanded.clear();
  showPeople.clear();
  loadedReports.clear();
  failed.value = null;
  for (const unit of data?.units ?? []) if (unit.level === 0 && unit.expanded) expanded.add(unit.id);
});

const windowUnits = computed(() => current.value?.units ?? []);

function subUnits(unit: ChartUnit): ChartUnit[] {
  const fromWindow = childrenOf(windowUnits.value, unit.id);
  return fromWindow.length > 0 ? fromWindow : loaded.get(unit.id) ?? [];
}

async function askChart(query: Record<string, string | number>): Promise<OrgChartView | null> {
  try {
    return await fetcher('/api/huvela/ui/people/directory/chart', {
      query: { dottedLines: props.dottedLines ? 'true' : 'false', ...(date.value ? { date: date.value } : {}), ...query },
    }) as OrgChartView;
  }
  catch {
    failed.value = t('huvela.people.directory.chart.load_failed');
    return null;
  }
}

async function loadUnits(unit: ChartUnit): Promise<boolean> {
  if (subUnits(unit).length > 0) return true;
  loading.add(unit.id);
  failed.value = null;
  const window = await askChart({ rootUnitId: unit.id, depth: 1, view: 'units' });
  loading.delete(unit.id);
  if (!window) return false;
  loaded.set(unit.id, window.units.filter(item => item.parentId === unit.id));
  return true;
}

async function toggle(unit: ChartUnit) {
  if (unit.childCount === 0) return;
  if (expanded.has(unit.id)) {
    expanded.delete(unit.id);
    return;
  }
  if (await loadUnits(unit)) expanded.add(unit.id);
}

async function loadReports(id: string): Promise<void> {
  loading.add(id);
  failed.value = null;
  const window = await askChart({ relationshipId: id, depth: 1, view: 'people' });
  loading.delete(id);
  if (window?.reports) loadedReports.set(id, { nodes: window.reports.nodes, dotted: window.reports.dottedLines ?? [] });
}

/** The canvas asked for the children of a box ("+n"). */
async function expandFromCanvas(id: string): Promise<void> {
  if (current.value?.view === 'people') {
    await loadReports(id);
    return;
  }
  const unit = [...windowUnits.value, ...[...loaded.values()].flat()].find(item => item.id === id);
  if (!unit) return;
  if (await loadUnits(unit)) expanded.add(unit.id);
}

// ---- what is drawn

const restrictedLabel = computed(() => t('huvela.people.directory.restricted.name'));
const unitsGraph = computed(() => unitGraph([...windowUnits.value, ...[...loaded.values()].flat()]));
const reportNodes = computed(() => mergeReports(current.value?.reports?.nodes ?? [], ...[...loadedReports.values()].map(item => item.nodes)));
const reportDotted = computed<ChartEdge[]>(() => {
  const seen = new Set<string>();
  return [...(current.value?.reports?.dottedLines ?? []), ...[...loadedReports.values()].flatMap(item => item.dotted)].filter((edge) => {
    const key = `${edge.from.relationshipId}>${edge.to.relationshipId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
});
const peopleGraph = computed(() => reportsGraph(reportNodes.value, current.value?.reports?.dottedLines === null ? null : reportDotted.value, restrictedLabel.value));

interface Row {
  readonly unit: ChartUnit;
  readonly level: number;
  readonly parentId: string | null;
  readonly position: number;
  readonly size: number;
}

/** The units shown in the tree twin, depth first, each with its level in the tree as drawn. */
const rows = computed<Row[]>(() => {
  const out: Row[] = [];
  const walk = (unit: ChartUnit, level: number, parentId: string | null, position: number, size: number) => {
    out.push({ unit, level, parentId, position, size });
    if (!expanded.has(unit.id)) return;
    const children = subUnits(unit);
    children.forEach((child, index) => walk(child, level + 1, unit.id, index + 1, children.length));
  };
  const roots = rootsOf(windowUnits.value);
  roots.forEach((root, index) => walk(root, 1, null, index + 1, roots.length));
  return out;
});

/** The reporting lines in the people twin, depth first. */
const reportRows = computed(() => {
  const byParent = new Map<string | null, ReportNode[]>();
  const ids = new Set(reportNodes.value.map(node => node.id));
  for (const node of reportNodes.value) {
    const parent = node.parentId !== null && ids.has(node.parentId) ? node.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), node]);
  }
  const out: { node: ReportNode; depth: number; more: number }[] = [];
  const walk = (node: ReportNode, depth: number) => {
    const kids = byParent.get(node.id) ?? [];
    out.push({ node, depth, more: Math.max(0, node.childCount - kids.length) });
    for (const kid of kids) walk(kid, depth + 1);
  };
  for (const root of byParent.get(null) ?? []) walk(root, 0);
  return out;
});

const path = computed(() => current.value?.path ?? []);
const parentOfRoot = computed(() => path.value[path.value.length - 1] ?? null);
const dotted = computed(() => current.value?.dottedLines ?? []);

// ---- selection, focus and the keyboard of the list twin

const selected = ref<string | null>(null);
interface CanvasHandle {
  focus(id: string): Promise<void>;
}
const canvas = ref<CanvasHandle | null>(null);
/** A function ref: the two canvases (units, people) are different generic instances of one component. */
const setCanvas = (element: unknown): void => {
  canvas.value = element as CanvasHandle | null;
};
const canvasView = ref<'canvas' | 'list'>('canvas');
const compactView = ref<'card' | 'list'>('card');

/** The box a search or a link asked to focus: the person's unit, or the person's node. */
function focusTarget(data: OrgChartView | undefined): string | null {
  if (!data) return null;
  if (data.view === 'people') return data.reports?.focusId ?? null;
  return data.focusPersonId ? data.rootUnitId : null;
}

watchScreenData(() => chart.data, (data) => {
  selected.value = focusTarget(data);
});

watch([() => chart.data, canvas], ([data, handle]) => {
  const id = focusTarget(data);
  if (id && handle) void handle.focus(id);
}, { flush: 'post' });

const focused = ref<string | null>(null);
const tree = ref<HTMLElement | null>(null);

function focusRow(id: string) {
  focused.value = id;
  void nextTick(() => tree.value?.querySelector<HTMLElement>(`[data-unit="${id}"]`)?.focus());
}

function pick(row: Row) {
  selected.value = row.unit.id;
  void toggle(row.unit);
}

function onKey(event: KeyboardEvent, row: Row) {
  const index = rows.value.findIndex(item => item.unit.id === row.unit.id);
  const move = (to: number) => {
    const target = rows.value[to];
    if (target) focusRow(target.unit.id);
  };
  switch (event.key) {
    case 'ArrowDown':
      move(index + 1);
      break;
    case 'ArrowUp':
      move(index - 1);
      break;
    case 'Home':
      move(0);
      break;
    case 'End':
      move(rows.value.length - 1);
      break;
    case 'ArrowRight':
      if (row.unit.childCount > 0 && !expanded.has(row.unit.id)) void toggle(row.unit);
      else move(index + 1);
      break;
    case 'ArrowLeft':
      if (expanded.has(row.unit.id)) expanded.delete(row.unit.id);
      else if (row.parentId) focusRow(row.parentId);
      break;
    case 'Enter':
    case ' ':
      selected.value = row.unit.id;
      void toggle(row.unit);
      break;
    default:
      return;
  }
  event.preventDefault();
}

const tabStop = computed(() => (focused.value && rows.value.some(row => row.unit.id === focused.value) ? focused.value : rows.value[0]?.unit.id ?? null));

function open(id: string): void {
  if (current.value?.view === 'people') {
    const node = reportNodes.value.find(item => item.id === id);
    if (node?.slot.kind === 'person') void navigateTo(`/huvela/directory/${node.slot.personId}`);
    return;
  }
  emit('navigate', id);
}

// ---- the "as of" control and the phone

const root = ref<HTMLElement | null>(null);
const { width } = useElementSize(root);
/** Under `@3xl` (48rem): no canvas, a focus card. */
const compact = computed(() => width.value > 0 && width.value < 768);

const graphCopy = useGraphCanvasCopy();
const canvasCopy = computed(() => ({
  ...graphCopy.value,
  canvas: t('huvela.people.directory.chart.title'),
  viewCanvas: t('huvela.people.directory.chart.title'),
}));
const scrubberCopy = useAsOfScrubberCopy();
const meta = computed(() => shown.value);
const today = computed(() => meta.value?.today ?? '');
const readDate = computed({
  get: () => date.value || today.value,
  set: (value: string) => {
    date.value = value === today.value ? '' : value;
  },
});
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'long', timeZone: 'UTC' }));
const formatDay = (day: string) => dateFormat.value.format(new Date(`${day}T00:00:00Z`));
const ticks = computed(() => changeTicks(meta.value?.changes ?? [], (change) => {
  const count = change.opens + change.changes + change.closes;
  return t('huvela.people.directory.chart.tick', { count }, count);
}));
const range = computed(() => tickRange(ticks.value, today.value));

const empty = computed(() => {
  if (current.value?.viewerLinked === false) {
    return {
      icon: 'i-lucide-user-x',
      title: t('huvela.people.directory.unlinked.title'),
      description: t('huvela.people.directory.unlinked.description'),
    };
  }
  if (props.view === 'people') {
    return { icon: 'i-lucide-network', title: t('huvela.people.directory.chart.people_empty.title'), description: t('huvela.people.directory.chart.people_empty.description') };
  }
  return {
    icon: 'i-lucide-network',
    title: t('huvela.people.directory.chart.empty.title'),
    description: t('huvela.people.directory.chart.empty.description'),
  };
});

const [DefineList, ReuseList] = createReusableTemplate();
</script>

<template>
  <div
    ref="root"
    class="flex flex-col gap-4"
  >
    <AsOfScrubber
      v-if="meta && today"
      v-model="readDate"
      class="w-full max-w-3xl"
      :ticks="ticks"
      :min="range.min"
      :max="range.max"
      :today="today"
      :copy="scrubberCopy"
      :locale="locale"
    />
    <p
      v-if="meta"
      class="text-sm"
      :class="date ? 'text-info' : 'text-muted'"
      role="status"
    >
      {{ date ? t('huvela.people.directory.chart.as_of', { date: formatDay(meta.on) }) : t('huvela.people.directory.chart.as_of_today', { date: formatDay(meta.on) }) }}
    </p>

    <HuvelaRegion
      :query="region"
      :empty="empty"
      :not-found="{ title: t('huvela.people.directory.card.not_found.title'), description: t('huvela.people.directory.card.not_found.description') }"
    >
      <template #default="{ data }">
        <div
          class="flex flex-col gap-4"
          :aria-busy="stale"
        >
          <nav
            v-if="data.view === 'units' && path.length > 0"
            class="flex flex-wrap items-center gap-2"
            :aria-label="t('huvela.people.directory.chart.path')"
          >
            <UButton
              v-if="parentOfRoot"
              :label="t('huvela.people.directory.chart.up', { unit: parentOfRoot.name })"
              icon="i-lucide-arrow-up"
              color="neutral"
              variant="outline"
              @click="emit('navigate', parentOfRoot.id)"
            />
            <ol class="flex flex-wrap items-center gap-1 text-sm text-muted">
              <li
                v-for="(step, index) in path"
                :key="step.id"
                class="flex items-center gap-1"
              >
                <UIcon
                  v-if="index > 0"
                  name="i-lucide-chevron-right"
                  class="size-4"
                  aria-hidden="true"
                />
                <UButton
                  :label="step.name"
                  color="neutral"
                  variant="link"
                  @click="emit('navigate', step.id)"
                />
              </li>
            </ol>
          </nav>

          <p
            v-if="failed"
            class="text-sm text-error"
            role="alert"
          >
            {{ failed }}
          </p>

          <!-- the list twin: the tree of units, or the reporting lines, with the same facts as the canvas -->
          <DefineList>
            <ul
              v-if="data.view === 'units'"
              ref="tree"
              role="tree"
              class="flex flex-col gap-2"
              :aria-label="t('huvela.people.directory.chart.title')"
            >
              <li
                v-for="row in rows"
                :key="row.unit.id"
                role="treeitem"
                :aria-level="row.level"
                :aria-posinset="row.position"
                :aria-setsize="row.size"
                :aria-expanded="row.unit.childCount > 0 ? expanded.has(row.unit.id) : undefined"
                :aria-selected="selected === row.unit.id"
                :aria-busy="loading.has(row.unit.id) || undefined"
                :aria-label="row.unit.name"
                class="flex flex-col gap-2 rounded-md border border-default p-3"
                :class="selected === row.unit.id ? 'bg-elevated' : ''"
                :style="{ marginInlineStart: `${Math.min(row.level - 1, 6) * 1.5}rem` }"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    :data-unit="row.unit.id"
                    :tabindex="tabStop === row.unit.id ? 0 : -1"
                    class="flex min-h-11 min-w-0 items-center gap-2 rounded-md px-1 text-start focus-visible:outline-2 focus-visible:outline-primary"
                    @click="pick(row)"
                    @focus="focused = row.unit.id"
                    @keydown="onKey($event, row)"
                  >
                    <UIcon
                      :name="row.unit.childCount === 0 ? 'i-lucide-dot' : expanded.has(row.unit.id) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                      class="size-5 shrink-0 text-muted"
                      aria-hidden="true"
                    />
                    <span class="font-heading font-medium text-highlighted">{{ row.unit.name }}</span>
                    <span class="text-sm text-muted">
                      {{ t('huvela.people.directory.chart.people_count', { count: headcountOf(row.unit) }) }}
                      <template v-if="row.unit.childCount > 0"> · {{ t('huvela.people.directory.chart.units_count', { count: row.unit.childCount }) }}</template>
                    </span>
                  </button>
                  <UButton
                    v-if="row.unit.id !== data.rootUnitId"
                    :label="t('huvela.people.directory.chart.open')"
                    icon="i-lucide-locate-fixed"
                    color="neutral"
                    variant="ghost"
                    @click="emit('navigate', row.unit.id)"
                  />
                </div>

                <div class="flex flex-col gap-1 @3xl:flex-row @3xl:flex-wrap @3xl:items-center @3xl:gap-4">
                  <OrgChartSlot
                    v-if="row.unit.head"
                    :entry="row.unit.head"
                    :role="t('huvela.people.directory.chart.head')"
                  />
                  <UBadge
                    v-else-if="row.unit.vacant"
                    :label="t('huvela.people.directory.chart.vacant')"
                    color="warning"
                    variant="subtle"
                    class="self-start @3xl:self-center"
                  />
                  <template v-if="row.unit.acting">
                    <span
                      v-if="row.unit.head"
                      class="text-sm text-muted"
                    >{{ t('huvela.people.directory.chart.away') }}</span>
                    <OrgChartSlot
                      :entry="row.unit.acting"
                      :role="t('huvela.people.directory.chart.acting')"
                    />
                  </template>
                  <OrgChartSlot
                    v-if="row.unit.vacant && !row.unit.acting && row.unit.inheritedManager"
                    :entry="row.unit.inheritedManager"
                    :role="t('huvela.people.directory.chart.managed_by')"
                  />
                </div>

                <div v-if="row.unit.members.length > 0">
                  <UButton
                    :label="showPeople.has(row.unit.id) ? t('huvela.people.directory.chart.hide_people') : t('huvela.people.directory.chart.show_people', { count: row.unit.members.length })"
                    :icon="showPeople.has(row.unit.id) ? 'i-lucide-chevron-up' : 'i-lucide-users'"
                    color="neutral"
                    variant="link"
                    :aria-expanded="showPeople.has(row.unit.id)"
                    @click="showPeople.has(row.unit.id) ? showPeople.delete(row.unit.id) : showPeople.add(row.unit.id)"
                  />
                  <ul
                    v-if="showPeople.has(row.unit.id)"
                    class="mt-1 grid grid-cols-1 gap-1 @3xl:grid-cols-3"
                    :aria-label="t('huvela.people.directory.chart.members_of', { unit: row.unit.name })"
                  >
                    <li
                      v-for="(member, index) in row.unit.members"
                      :key="member.kind === 'person' ? member.relationshipId : `restricted-${index}`"
                    >
                      <OrgChartSlot :entry="member" />
                    </li>
                  </ul>
                </div>
              </li>
            </ul>
            <ul
              v-else
              class="flex flex-col gap-2"
              :aria-label="t('huvela.people.directory.chart.title')"
            >
              <li
                v-for="row in reportRows"
                :key="row.node.id"
                class="flex flex-col gap-1 rounded-md border border-default p-3"
                :class="selected === row.node.id ? 'bg-elevated' : ''"
                :style="{ marginInlineStart: `${Math.min(row.depth, 6) * 1.5}rem` }"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <OrgChartSlot :entry="row.node.slot" />
                  <span
                    v-if="row.node.slot.kind === 'person'"
                    class="text-sm text-muted"
                  >
                    {{ [row.node.unitName, t('huvela.people.directory.chart.reports_count', { count: row.node.childCount })].filter(Boolean).join(' · ') }}
                  </span>
                  <span
                    v-else
                    class="text-sm text-muted"
                  >
                    {{ t('huvela.people.directory.chart.restricted_reason') }}
                  </span>
                </div>
                <UButton
                  v-if="row.more > 0"
                  :label="canvasCopy.more(row.more)"
                  icon="i-lucide-chevrons-down"
                  color="neutral"
                  variant="link"
                  class="self-start"
                  :loading="loading.has(row.node.id)"
                  @click="expandFromCanvas(row.node.id)"
                />
              </li>
            </ul>
          </DefineList>

          <template v-if="compact">
            <div
              role="group"
              :aria-label="t('huvela.people.directory.chart.focus.view_label')"
              class="flex items-center gap-2"
            >
              <UButton
                :label="t('huvela.people.directory.chart.focus.show_card')"
                icon="i-lucide-scan-eye"
                color="neutral"
                :variant="compactView === 'card' ? 'subtle' : 'outline'"
                :aria-pressed="compactView === 'card'"
                @click="compactView = 'card'"
              />
              <UButton
                :label="t('huvela.people.directory.chart.focus.show_list')"
                icon="i-lucide-list-tree"
                color="neutral"
                :variant="compactView === 'list' ? 'subtle' : 'outline'"
                :aria-pressed="compactView === 'list'"
                @click="compactView = 'list'"
              />
            </div>
            <ReuseList v-if="compactView === 'list'" />
            <ChartFocusCard
              v-else-if="data.view === 'units'"
              v-model:selected="selected"
              :graph="unitsGraph"
              :up-label="name => t('huvela.people.directory.chart.focus.up', { name })"
              :above-label="t('huvela.people.directory.chart.focus.parent')"
              :below-label="t('huvela.people.directory.chart.focus.children')"
              :no-children-label="t('huvela.people.directory.chart.focus.no_children')"
              :more-label="count => canvasCopy.more(count)"
              @expand="expandFromCanvas"
            >
              <template #card="{ node }">
                <OrgChartUnitCard
                  :unit="node.data"
                  zoom="near"
                />
              </template>
            </ChartFocusCard>
            <ChartFocusCard
              v-else
              v-model:selected="selected"
              :graph="peopleGraph"
              :up-label="name => t('huvela.people.directory.chart.focus.up', { name })"
              :above-label="t('huvela.people.directory.chart.focus.parent')"
              :below-label="t('huvela.people.directory.chart.focus.children')"
              :no-children-label="t('huvela.people.directory.chart.focus.no_children')"
              :more-label="count => canvasCopy.more(count)"
              @expand="expandFromCanvas"
            >
              <template #card="{ node }">
                <OrgChartPersonCard
                  :node="node.data"
                  zoom="near"
                />
              </template>
            </ChartFocusCard>
          </template>
          <GraphCanvas
            v-else-if="data.view === 'units'"
            :ref="setCanvas"
            v-model:selected="selected"
            v-model:view="canvasView"
            :nodes="unitsGraph.nodes"
            :edges="unitsGraph.edges"
            :copy="canvasCopy"
            :node-width="260"
            :node-height="120"
            @expand="expandFromCanvas"
            @open="open"
          >
            <template #node="{ node, zoom }">
              <OrgChartUnitCard
                :unit="node.data"
                :zoom="zoom"
              />
            </template>
            <template #list>
              <ReuseList />
            </template>
          </GraphCanvas>
          <GraphCanvas
            v-else
            :ref="setCanvas"
            v-model:selected="selected"
            v-model:view="canvasView"
            :nodes="peopleGraph.nodes"
            :edges="peopleGraph.edges"
            :copy="canvasCopy"
            :node-width="260"
            :node-height="96"
            @expand="expandFromCanvas"
            @open="open"
          >
            <template #node="{ node, zoom }">
              <OrgChartPersonCard
                :node="node.data"
                :zoom="zoom"
              />
            </template>
            <template #list>
              <ReuseList />
            </template>
          </GraphCanvas>

          <section
            v-if="data.view === 'units' && dottedLines && dotted.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader
              :title="t('huvela.people.directory.chart.dotted_title')"
              :description="t('huvela.people.directory.chart.dotted_description')"
            />
            <ul class="flex flex-col gap-1">
              <li
                v-for="edge in dotted"
                :key="`${edge.from.relationshipId}-${edge.to.relationshipId}`"
                class="flex flex-wrap items-center gap-2"
              >
                <OrgChartSlot :entry="edge.from" />
                <UIcon
                  name="i-lucide-arrow-right"
                  class="size-4 text-muted"
                  aria-hidden="true"
                />
                <span class="sr-only">{{ t('huvela.people.directory.chart.dotted_to') }}</span>
                <OrgChartSlot :entry="edge.to" />
              </li>
            </ul>
          </section>
          <p
            v-else-if="data.view === 'units' && dottedLines"
            class="text-sm text-muted"
          >
            {{ t('huvela.people.directory.chart.no_dotted') }}
          </p>
        </div>
      </template>
    </HuvelaRegion>
  </div>
</template>
