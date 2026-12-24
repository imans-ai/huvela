<script setup lang="ts">
/**
 * The Units page body: the organisation structure drawn as a chart of units (`GraphCanvas`) beside
 * the selected unit's detail and history, read as of a date with the `AsOfScrubber` (ticks where a
 * unit opens, changes or closes), a search over the units, what is already recorded for later
 * dates, and the create form. The unit tree list is the chart's twin behind the toggle and the
 * whole page on a phone, where a tapped unit's detail opens in a full-width sheet over the list
 * (closing it is the way back). The chart opens with the branches below the top unit's sub-units
 * folded and never fits below a readable zoom. The date and the selected unit live in the address
 * (`?on=`, `?unit=`), so a view can be shared.
 *
 * Dragging a unit onto another, or "Move to…" in its menu or beside its detail, opens the dated
 * move form with the new parent and a date filled in. Nothing is saved before the form is
 * submitted, and the server still refuses a cycle.
 */
import { createReusableTemplate, useElementSize } from '@vueuse/core';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useCatalogOptions } from '../../../kernel/catalog';
import { type HuvelaQuery, HuvelaRegion, type RegionStatus } from '../../../kernel/screens';
import { AsOfScrubber, GraphCanvas, tickRange, useAsOfScrubberCopy, useGraphCanvasCopy } from '../../../kernel/visual';
import UnitDetail from './UnitDetail.vue';
import UnitForm from './UnitForm.vue';
import UnitNodeCard from './UnitNodeCard.vue';
import UnitTreeList from './UnitTreeList.vue';
import { changeTicks, initiallyFolded, moveDate, moveRefusal, unitsGraph } from './graph';
import { type UnitDetail as UnitDetailView, type UnitNode, type UnitTree, ancestorsOf, visibleRows } from './model';
import { unitSummarySources } from './panels';
import { useUnitTree } from './queries';

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const toast = useToast();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.org.manage'));

const queryText = (key: string) => (typeof route.query[key] === 'string' ? route.query[key] as string : '');
const on = computed({
  get: () => queryText('on'),
  set: (value: string) => void router.replace({ query: { ...route.query, on: value || undefined } }),
});
const selected = computed<string | null>({
  get: () => queryText('unit') || null,
  set: (value: string | null) => void router.replace({ query: { ...route.query, unit: value ?? undefined } }),
});

const search = ref('');
const tree = useUnitTree(() => ({ on: on.value }));
// A cached query may already have data on the client while SSR rendered its loading state.
const mounted = ref(false);
onMounted(() => {
  mounted.value = true;
});
const types = useCatalogOptions('org.unit_type');
const typeLabels = computed(() => Object.fromEntries(types.options.value.map(option => [option.value, option.label])));

// ---- the last tree stays on screen while the next date loads, so that scrubbing never blanks the chart

const shownTree = ref<UnitTree | null>(null);
watch(() => tree.data, (data) => {
  if (data) shownTree.value = data;
}, { immediate: true });
const stale = computed(() => tree.status === 'loading' && shownTree.value !== null);
const region: HuvelaQuery<UnitTree> = {
  get data() {
    return mounted.value ? (stale.value ? shownTree.value ?? undefined : tree.data) : undefined;
  },
  get status(): RegionStatus {
    return mounted.value ? (stale.value ? 'ready' : tree.status) : 'loading';
  },
  get message() {
    return tree.message;
  },
  refresh: () => tree.refresh(),
};

// ---- the date read

/** The server's today, known whenever the tree was last read without a date. */
const today = ref('');
watch(() => tree.data, (data) => {
  if (data && !on.value) today.value = data.on;
}, { immediate: true });
const browserToday = () => new Date().toLocaleDateString('sv');
/** The date read: the one chosen, else the server's today once known, else the browser's. */
const readOn = computed({
  get: () => on.value || shownTree.value?.on || today.value || browserToday(),
  set: (value: string) => {
    on.value = value === today.value ? '' : value;
  },
});
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));
const scrubberCopy = useAsOfScrubberCopy();
const ticks = computed(() => changeTicks(shownTree.value?.changes ?? [], (change) => {
  const count = change.opens + change.changes + change.closes;
  return t('huvela.org.structure.units.tick', { count }, count);
}));
const range = computed(() => tickRange(ticks.value, today.value || browserToday()));

// ---- who heads each unit comes from another area

const summarySource = unitSummarySources()[0];
const summaries = summarySource?.read(() => on.value);
const people = computed<'loading' | 'known' | 'hidden'>(() => {
  if (!summaries) return 'hidden';
  if (summaries.status === 'loading') return 'loading';
  return summaries.status === 'ready' || summaries.status === 'empty' ? 'known' : 'hidden';
});

// ---- the chart and its twin

const root = ref<HTMLElement | null>(null);
const { width } = useElementSize(root);
/** Under `@3xl` (48rem): the list and the detail below it, no chart. */
const compact = computed(() => width.value > 0 && width.value < 768);
const preferred = ref<'canvas' | 'list'>('canvas');
const view = computed<'canvas' | 'list'>({
  get: () => (compact.value ? 'list' : preferred.value),
  set: (value) => {
    preferred.value = value;
  },
});
const graphCopy = useGraphCanvasCopy();
const canvasCopy = computed(() => ({ ...graphCopy.value, canvas: t('huvela.org.structure.units.chart_label'), viewCanvas: t('huvela.org.structure.units.chart_label') }));

const units = computed(() => shownTree.value?.units ?? []);
const graph = computed(() => unitsGraph(units.value, summaries?.data));

/** The chart's folded branches: set once from the first tree read, then the user's. */
const folded = ref<string[]>([]);
let foldedSet = false;
watch(units, (list) => {
  if (foldedSet || list.length === 0) return;
  folded.value = initiallyFolded(list, selected.value);
  foldedSet = true;
}, { immediate: true });
/** A unit selected anywhere (the list, the detail's path or sub-units) is drawn on the chart. */
watch(selected, (id) => {
  if (!id) return;
  const above = new Set(ancestorsOf(units.value, id));
  if (folded.value.some(item => above.has(item))) folded.value = folded.value.filter(item => !above.has(item));
});
const shown = computed(() => visibleRows(units.value, new Set(units.value.map(unit => unit.id)), search.value));

interface CanvasHandle {
  focus(id: string): Promise<void>;
}
const canvas = ref<CanvasHandle | null>(null);
const setCanvas = (element: unknown): void => {
  canvas.value = element as CanvasHandle | null;
};

/** A search brings the first matching unit into view on the chart. */
watch(search, (text) => {
  if (text.trim() === '') return;
  const first = shown.value.find(row => row.match);
  if (first) void canvas.value?.focus(first.node.id);
});

watch(() => tree.data, (data) => {
  if (data && !selected.value && data.units[0]) selected.value = data.units[0].id;
});
onMounted(() => {
  if (!selected.value && tree.data?.units[0]) selected.value = tree.data.units[0].id;
});

const detail = ref<HTMLElement | null>(null);
async function select(id: string) {
  selected.value = id;
  await nextTick();
  detail.value?.scrollIntoView({ block: 'nearest' });
}

/** On a phone the detail is a sheet over the list: a tap on a unit opens it, closing it goes back. */
const sheetOpen = ref(false);
watch(compact, (narrow) => {
  if (!narrow) sheetOpen.value = false;
});
function pick(id: string | null) {
  selected.value = id;
  if (compact.value && id) sheetOpen.value = true;
}

/** Enter or a double click on a unit of the chart: the focus goes to its detail. */
async function openDetail(id: string) {
  selected.value = id;
  await nextTick();
  detail.value?.focus();
}

/** Reads the tree on the date of an upcoming change, with its unit selected. */
function jumpTo(unitId: string, date: string) {
  void router.replace({ query: { ...route.query, on: date, unit: unitId } });
  if (compact.value) sheetOpen.value = true;
}

const createOpen = ref(false);
async function changed(unit: UnitDetailView | null) {
  await tree.refresh();
  if (unit) selected.value = unit.id;
}

// ---- moving a unit: the form opens, nothing is saved

const moving = ref<{ unit: UnitNode; parentId: string | null } | null>(null);
const moveOpen = ref(false);

async function startMove(unitId: string, parentId: string | null) {
  const unit = units.value.find(item => item.id === unitId);
  if (!unit) return;
  moving.value = { unit, parentId };
  await nextTick();
  moveOpen.value = true;
}

function onDrop(drop: { id: string; targetId: string }) {
  const refusal = moveRefusal(units.value, drop.id, drop.targetId);
  if (refusal === null) {
    void startMove(drop.id, drop.targetId);
    return;
  }
  const name = units.value.find(unit => unit.id === drop.id)?.name ?? '';
  const parent = units.value.find(unit => unit.id === drop.targetId)?.name ?? '';
  toast.add({ title: t(`huvela.org.structure.units.refused.${refusal}`, { name, parent }), color: 'warning' });
}

const [DefineTwin, ReuseTwin] = createReusableTemplate();
const [DefineDetail, ReuseDetail] = createReusableTemplate();
</script>

<template>
  <div ref="root">
    <ImansToolbar
      v-model:search="search"
      :search-placeholder="t('huvela.org.structure.units.search')"
      :hidden="mounted && tree.status === 'empty'"
    >
      <template #actions>
        <UButton
          v-if="canManage"
          :label="t('huvela.org.structure.units.new')"
          icon="i-lucide-plus"
          color="primary"
          @click="createOpen = true"
        />
      </template>
    </ImansToolbar>

    <AsOfScrubber
      v-if="mounted && shownTree && tree.status !== 'empty'"
      v-model="readOn"
      class="w-full max-w-3xl py-2"
      :ticks="ticks"
      :min="range.min"
      :max="range.max"
      :today="today || undefined"
      :copy="scrubberCopy"
      :locale="locale"
    />

    <ImansEmptyState
      v-if="mounted && tree.status === 'empty'"
      icon="i-lucide-folder-tree"
      :heading-level="2"
      :title="t('huvela.org.structure.units.empty.title')"
      :description="canManage ? t('huvela.org.structure.units.empty.description_manage') : t('huvela.org.structure.units.empty.description')"
      :action-label="canManage ? t('huvela.org.structure.units.empty.action') : undefined"
      @action="createOpen = true"
    />
    <HuvelaRegion
      v-else
      :query="region"
    >
      <template #default="{ data }">
        <div
          class="grid grid-cols-1 gap-6 @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
          :aria-busy="stale"
        >
          <div class="flex min-w-0 flex-col gap-4">
            <DefineTwin>
              <ImansNoResults
                v-if="search.trim() !== '' && shown.length === 0"
                @clear-filters="search = ''"
              />
              <UnitTreeList
                v-else-if="data.units.length > 0"
                :selected="selected"
                :units="data.units"
                :search="search"
                :type-labels="typeLabels"
                @update:selected="pick"
              />
              <p
                v-else
                class="p-4 text-sm text-muted"
              >
                {{ t('huvela.org.structure.units.none_on_date') }}
              </p>
            </DefineTwin>
            <DefineDetail>
              <UnitDetail
                v-if="selected"
                :key="selected"
                :unit-id="selected"
                :on="data.on"
                :type-labels="typeLabels"
                :can-manage="canManage"
                @changed="changed"
                @select="select"
                @move="startMove($event, null)"
              />
              <ImansEmptyState
                v-else
                icon="i-lucide-mouse-pointer-click"
                :heading-level="2"
                :title="t('huvela.org.structure.units.pick.title')"
                :description="t('huvela.org.structure.units.pick.description')"
                size="sm"
              />
            </DefineDetail>
            <section
              class="flex min-w-0 flex-col gap-2"
              :aria-label="t('huvela.org.structure.units.tree_label')"
            >
              <p
                v-if="on"
                class="text-sm text-info"
                role="status"
              >
                {{ t('huvela.org.structure.units.reading_on', { date: formatDate(data.on) }) }}
              </p>
              <p
                v-if="people === 'hidden' && !compact && view === 'canvas'"
                class="text-sm text-muted"
              >
                {{ t('huvela.org.structure.units.people_hidden') }}
              </p>
              <div
                v-if="compact"
                class="rounded-md border border-default p-2"
              >
                <ReuseTwin />
              </div>
              <GraphCanvas
                v-else
                :ref="setCanvas"
                v-model:selected="selected"
                v-model:view="view"
                v-model:collapsed="folded"
                :nodes="graph.nodes"
                :edges="graph.edges"
                :copy="canvasCopy"
                :node-width="260"
                :node-height="144"
                :draggable="canManage"
                :min-fit-zoom="0.5"
                @open="openDetail"
                @drop="onDrop"
              >
                <template #node="{ node, zoom }">
                  <UnitNodeCard
                    :data="node.data"
                    :zoom="zoom"
                    :type-label="typeLabels[node.data.unit.typeCode] ?? node.data.unit.typeCode"
                    :people="people"
                    :can-manage="canManage"
                    :next-change="node.data.unit.nextChangeOn ? t('huvela.org.structure.units.changes_on', { date: formatDate(node.data.unit.nextChangeOn) }) : null"
                    @select="openDetail(node.id)"
                    @move="startMove(node.id, null)"
                  />
                </template>
                <template #list>
                  <div class="rounded-md border border-default p-2">
                    <ReuseTwin />
                  </div>
                </template>
              </GraphCanvas>
            </section>
            <section
              v-if="data.upcoming.length > 0"
              class="rounded-md border border-default p-4"
            >
              <ImansSectionHeader
                :title="t('huvela.org.structure.units.upcoming.title')"
                :description="t('huvela.org.structure.units.upcoming.description', { date: formatDate(data.on) })"
                :level="2"
              />
              <ul class="flex flex-col gap-2">
                <li
                  v-for="item in data.upcoming"
                  :key="`${item.unitId}-${item.on}-${item.kind}`"
                >
                  <UButton
                    color="neutral"
                    variant="ghost"
                    class="w-full justify-start"
                    @click="jumpTo(item.unitId, item.on)"
                  >
                    <UIcon
                      name="i-lucide-calendar-clock"
                      class="size-4 shrink-0 text-info"
                      aria-hidden="true"
                    />
                    <span class="flex min-w-0 flex-col text-start">
                      <span class="truncate font-medium text-highlighted">
                        {{ item.name }}
                      </span>
                      <span class="text-xs text-muted">
                        {{ t(`huvela.org.structure.units.upcoming.${item.kind}`, { date: formatDate(item.on) }) }}
                      </span>
                    </span>
                  </UButton>
                </li>
              </ul>
            </section>
          </div>
          <section
            v-if="!compact"
            ref="detail"
            tabindex="-1"
            class="min-w-0 scroll-mt-4 outline-none"
            :aria-label="t('huvela.org.structure.units.detail_label')"
          >
            <ReuseDetail />
          </section>
          <USlideover
            v-else
            v-model:open="sheetOpen"
            :title="t('huvela.org.structure.units.detail_label')"
            :ui="{ content: 'max-w-none' }"
          >
            <template #body>
              <ReuseDetail />
            </template>
          </USlideover>
        </div>
      </template>
    </HuvelaRegion>
    <UnitForm
      v-model:open="createOpen"
      :on="mounted ? readOn : ''"
      :parent-id="mounted ? tree.data?.units[0]?.id ?? null : null"
      @saved="changed"
    />
    <UnitForm
      v-if="moving"
      v-model:open="moveOpen"
      mode="move"
      :unit="moving.unit"
      :move-to="moving.parentId"
      :on="moveDate(readOn, today || browserToday())"
      @saved="changed"
    />
  </div>
</template>
