<script setup lang="ts">
/**
 * The job architecture matrix, on the Job Families page: Job Families as rows under their family
 * groups, Job Levels as columns in Career Track bands, and the Jobs of each family and level as
 * chips in their cell. The pure rules are in `./matrix`.
 *
 * - The comparable rank is a faint alignment guide labelled "display only": focusing or pointing at
 *   a cell tints the columns of the same comparable rank on every track. Nothing is computed from a
 *   position in the grid.
 * - A chip opens the Job's detail in a slideover. "Add a Job here" opens the Job form with the
 *   family and level filled in; the form's command validates, versions and audits as always.
 * - An empty cell reads "—". Jobs without a family or level are listed under the grid.
 * - Keyboard: one Tab stop; the arrows move across cells and through a cell's chips, Home and End go
 *   to the ends of the row, Enter opens.
 * - Below `@3xl` (a phone) one family at a time as a list by level; from `@3xl` the same list is the
 *   matrix's twin behind the view toggle. No animation, so reduced motion has nothing to stop.
 */
import { computed, nextTick, ref } from 'vue';
import { type HuvelaQuery, HuvelaRegion } from '../../../kernel/screens';
import JobDetail from './JobDetail.vue';
import JobForm from './JobForm.vue';
import type { JobFamilyRow, JobLevelRow, JobRow } from './model';
import { type JobMatrix, type MatrixPoint, alignedLevels, cellItems, familyLevels, jobMatrix, jobsIn, matrixMove, matrixStatus } from './matrix';
import { useJobFamilies, useJobLevels, useJobs } from './queries';

const props = defineProps<{ canManage: boolean }>();
const emit = defineEmits<{ changed: [] }>();

const KEY = 'huvela.org.structure.architecture.matrix';
const { t } = useI18n();

const families = useJobFamilies();
const levels = useJobLevels();
const jobs = useJobs();
const today = new Date().toISOString().slice(0, 10);
const readOn = computed(() => jobs.data?.[0]?.on ?? today);

const matrix = computed<JobMatrix | null>(() => (families.data && levels.data && jobs.data
  ? jobMatrix({ families: families.data, levels: levels.data, jobs: jobs.data })
  : null));

async function refresh() {
  await Promise.all([families.refresh(), levels.refresh(), jobs.refresh()]);
}
defineExpose({ refresh });

const region = computed<HuvelaQuery<JobMatrix>>(() => ({
  data: matrix.value ?? undefined,
  status: matrixStatus({ families: families.status, levels: levels.status, jobs: jobs.status }, matrix.value),
  message: families.message ?? levels.message ?? jobs.message,
  refresh,
}));

type View = 'matrix' | 'list';
const view = ref<View>('matrix');

const trackLabel = (track: string) => t(`huvela.org.structure.architecture.tracks.${track}`);
const rankText = (level: JobLevelRow) => (level.comparableRank === null ? '—' : t(`${KEY}.rank_value`, { rank: level.comparableRank }));

/** Columns that open a track band, for the band's left rule. */
const bandStarts = computed(() => {
  const starts = new Set<number>();
  let index = 0;
  for (const band of matrix.value?.bands ?? []) {
    starts.add(index);
    index += band.span;
  }
  return starts;
});
const rowIndex = computed(() => new Map((matrix.value?.rows ?? []).map((family, index) => [family.id, index])));

/** The rank guide: the column pointed at or focused, and the columns of its comparable rank. */
const guide = ref<string | null>(null);
const aligned = computed(() => alignedLevels(matrix.value?.columns ?? [], guide.value));
const columnClass = (level: JobLevelRow, index: number) => [
  bandStarts.value.has(index) ? 'border-s border-default' : '',
  aligned.value.has(level.id) ? 'bg-elevated' : '',
];

function itemsAt(data: JobMatrix, row: number, column: number): number {
  const family = data.rows[row];
  const level = data.columns[column];
  if (!family || !level) return 1;
  return cellItems(jobsIn(data, family.id, level.id).length, props.canManage);
}

const grid = ref<HTMLElement | null>(null);
const focus = ref<MatrixPoint>({ row: 0, column: 0, item: 0 });
/** The focus point, kept inside the matrix when the data changes so that the grid keeps its Tab stop. */
const focused = computed<MatrixPoint>(() => {
  const data = matrix.value;
  if (!data || data.rows.length === 0 || data.columns.length === 0) return { row: 0, column: 0, item: 0 };
  const row = Math.min(focus.value.row, data.rows.length - 1);
  const column = Math.min(focus.value.column, data.columns.length - 1);
  return { row, column, item: Math.min(focus.value.item, itemsAt(data, row, column) - 1) };
});
const tabIndex = (row: number, column: number, item: number) => (focused.value.row === row && focused.value.column === column && focused.value.item === item ? 0 : -1);
const target = (row: number, column: number, item: number) => `${row}:${column}:${item}`;

/** The focus target an event came from, read from its `data-matrix` attribute. */
function pointOf(event: Event): MatrixPoint | null {
  const element = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-matrix]') : null;
  const [row, column, item] = (element?.dataset.matrix ?? '').split(':').map(Number);
  if (row === undefined || column === undefined || item === undefined || [row, column, item].some(Number.isNaN)) return null;
  return { row, column, item };
}

function onFocusIn(event: FocusEvent) {
  const point = pointOf(event);
  if (!point) return;
  focus.value = point;
  guide.value = matrix.value?.columns[point.column]?.id ?? null;
}

async function onKey(event: KeyboardEvent) {
  const data = matrix.value;
  const point = pointOf(event);
  if (!data || !point) return;
  const next = matrixMove(point, event.key, {
    rows: data.rows.length,
    columns: data.columns.length,
    items: (row, column) => itemsAt(data, row, column),
  });
  if (!next) return;
  event.preventDefault();
  focus.value = next;
  await nextTick();
  grid.value?.querySelector<HTMLElement>(`[data-matrix="${target(next.row, next.column, next.item)}"]`)?.focus();
}

/** The list by level: one family at a time. */
const chosenFamily = ref<string | null>(null);
const current = computed<JobFamilyRow | null>(() => {
  const rows = matrix.value?.rows ?? [];
  return rows.find(family => family.id === chosenFamily.value) ?? rows[0] ?? null;
});
const currentIndex = computed(() => (current.value ? rowIndex.value.get(current.value.id) ?? 0 : 0));
const familyId = computed({
  get: () => current.value?.id ?? '',
  set: (id: string) => {
    chosenFamily.value = id;
  },
});
const familyItems = computed(() => (matrix.value?.rows ?? []).map(family => ({
  value: family.id,
  label: family.parentName ? `${family.parentName} › ${family.name}` : family.name,
})));
function step(by: number) {
  const next = matrix.value?.rows[currentIndex.value + by];
  if (next) chosenFamily.value = next.id;
}

const detailOpen = ref(false);
const detailJob = ref<JobRow | null>(null);
function openJob(job: JobRow) {
  detailJob.value = job;
  detailOpen.value = true;
}

const formOpen = ref(false);
const preset = ref<{ familyId: string; levelId: string } | null>(null);
function addHere(family: JobFamilyRow, level: JobLevelRow) {
  preset.value = { familyId: family.id, levelId: level.id };
  formOpen.value = true;
}

function addToCurrent(level: JobLevelRow) {
  if (current.value) addHere(current.value, level);
}

async function changed() {
  await refresh();
  emit('changed');
}
</script>

<template>
  <section
    class="@container flex flex-col gap-3"
    aria-labelledby="org-job-matrix-title"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-col gap-1">
        <h2
          id="org-job-matrix-title"
          class="font-heading text-lg font-medium text-highlighted"
        >
          {{ t(`${KEY}.title`) }}
        </h2>
        <p class="text-sm text-muted">
          {{ t(`${KEY}.intro`) }}
        </p>
      </div>
      <div
        role="group"
        :aria-label="t(`${KEY}.view_label`)"
        class="hidden items-center gap-2 @3xl:flex"
      >
        <UButton
          :label="t(`${KEY}.view_matrix`)"
          icon="i-lucide-grid-3x3"
          color="neutral"
          :variant="view === 'matrix' ? 'subtle' : 'outline'"
          :aria-pressed="view === 'matrix'"
          @click="view = 'matrix'"
        />
        <UButton
          :label="t(`${KEY}.view_list`)"
          icon="i-lucide-list"
          color="neutral"
          :variant="view === 'list' ? 'subtle' : 'outline'"
          :aria-pressed="view === 'list'"
          @click="view = 'list'"
        />
      </div>
    </div>

    <HuvelaRegion
      :query="region"
      :empty="{ icon: 'i-lucide-grid-3x3', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }"
    >
      <template #default="{ data }">
        <div :class="view === 'matrix' ? 'hidden flex-col gap-2 @3xl:flex' : 'hidden'">
          <p class="flex flex-wrap items-center gap-1 text-xs text-muted">
            <UKbd value="arrowleft" />
            <UKbd value="arrowright" />
            <UKbd value="arrowup" />
            <UKbd value="arrowdown" />
            <span>{{ t(`${KEY}.keys_move`) }}</span>
            <UKbd value="enter" />
            <span>{{ t(`${KEY}.keys_open`) }}</span>
          </p>
          <div
            ref="grid"
            class="max-h-[70vh] overflow-auto rounded-md border border-default"
            @mouseleave="guide = null"
          >
            <table
              class="w-full border-separate border-spacing-0 text-sm"
              aria-describedby="org-job-matrix-note"
              @keydown="onKey"
              @focusin="onFocusIn"
            >
              <caption class="sr-only">
                {{ t(`${KEY}.caption`) }}
              </caption>
              <thead class="sticky top-0 z-20 bg-default">
                <tr>
                  <th
                    rowspan="2"
                    scope="col"
                    class="sticky start-0 z-10 min-w-40 border-b border-default bg-default px-3 py-2 text-start align-bottom font-medium text-muted"
                  >
                    {{ t(`${KEY}.family_column`) }}
                  </th>
                  <th
                    v-for="band in data.bands"
                    :key="band.track"
                    scope="colgroup"
                    :colspan="band.span"
                    class="border-s border-b border-default px-3 py-2 text-start text-xs font-medium text-muted"
                  >
                    {{ trackLabel(band.track) }}
                  </th>
                </tr>
                <tr>
                  <th
                    v-for="(level, columnIndex) in data.columns"
                    :key="level.id"
                    scope="col"
                    class="min-w-40 border-b border-default px-3 py-2 text-start font-medium text-highlighted"
                    :class="columnClass(level, columnIndex)"
                    @mouseenter="guide = level.id"
                  >
                    <span class="block">{{ level.name }}</span>
                    <span class="block text-xs font-normal text-muted">{{ level.code }}</span>
                  </th>
                </tr>
                <tr>
                  <th
                    scope="row"
                    class="sticky start-0 z-10 border-b border-default bg-default px-3 py-1 text-start text-xs font-normal text-muted"
                  >
                    <span class="flex flex-wrap items-center gap-1">
                      {{ t('huvela.org.structure.architecture.comparable_rank') }}
                      <UBadge
                        :label="t(`${KEY}.display_only`)"
                        color="neutral"
                        variant="outline"
                      />
                    </span>
                  </th>
                  <td
                    v-for="(level, columnIndex) in data.columns"
                    :key="level.id"
                    class="border-b border-dashed border-default px-3 py-1 text-xs text-dimmed"
                    :class="columnClass(level, columnIndex)"
                  >
                    {{ rankText(level) }}
                  </td>
                </tr>
              </thead>
              <tbody
                v-for="group in data.groups"
                :key="group.group?.id ?? 'none'"
              >
                <tr>
                  <th
                    scope="rowgroup"
                    :colspan="data.columns.length + 1"
                    class="border-b border-default bg-muted px-3 py-1 text-start text-xs font-medium text-muted"
                  >
                    {{ group.group?.name ?? t('huvela.org.structure.architecture.no_group') }}
                  </th>
                </tr>
                <tr
                  v-for="family in group.families"
                  :key="family.id"
                >
                  <th
                    scope="row"
                    class="sticky start-0 z-10 border-b border-default bg-default px-3 py-2 text-start align-top font-medium text-default"
                  >
                    {{ family.name }}
                  </th>
                  <td
                    v-for="(level, columnIndex) in data.columns"
                    :key="level.id"
                    class="border-b border-default p-1 align-top"
                    :class="columnClass(level, columnIndex)"
                    @mouseenter="guide = level.id"
                  >
                    <div class="flex flex-col gap-1">
                      <UButton
                        v-for="(job, jobIndex) in jobsIn(data, family.id, level.id)"
                        :key="job.id"
                        :label="job.title"
                        color="neutral"
                        variant="soft"
                        class="justify-start whitespace-normal text-start"
                        :data-matrix="target(rowIndex.get(family.id) ?? 0, columnIndex, jobIndex)"
                        :tabindex="tabIndex(rowIndex.get(family.id) ?? 0, columnIndex, jobIndex)"
                        @click="openJob(job)"
                      />
                      <div
                        v-if="jobsIn(data, family.id, level.id).length === 0 || canManage"
                        class="flex min-h-9 items-center gap-1 px-2"
                      >
                        <span
                          v-if="jobsIn(data, family.id, level.id).length > 0"
                          class="flex-1"
                        />
                        <span
                          v-else-if="canManage"
                          class="flex-1 text-dimmed"
                          aria-hidden="true"
                        >—</span>
                        <span
                          v-else
                          class="flex-1 rounded-sm text-dimmed focus-visible:outline-2 focus-visible:outline-primary"
                          :data-matrix="target(rowIndex.get(family.id) ?? 0, columnIndex, 0)"
                          :tabindex="tabIndex(rowIndex.get(family.id) ?? 0, columnIndex, 0)"
                        >—<span class="sr-only">{{ t(`${KEY}.empty_cell`, { family: family.name, level: level.name }) }}</span></span>
                        <UTooltip
                          v-if="canManage"
                          :text="t(`${KEY}.add_here`)"
                        >
                          <UButton
                            icon="i-lucide-plus"
                            color="neutral"
                            variant="ghost"
                            :aria-label="t(`${KEY}.add_here_named`, { family: family.name, level: level.name })"
                            :data-matrix="target(rowIndex.get(family.id) ?? 0, columnIndex, jobsIn(data, family.id, level.id).length)"
                            :tabindex="tabIndex(rowIndex.get(family.id) ?? 0, columnIndex, jobsIn(data, family.id, level.id).length)"
                            @click="addHere(family, level)"
                          />
                        </UTooltip>
                      </div>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div
          v-if="current"
          :class="view === 'list' ? 'flex flex-col gap-4' : 'flex flex-col gap-4 @3xl:hidden'"
        >
          <div class="flex items-end gap-2">
            <UFormField
              :label="t(`${KEY}.family_picker`)"
              class="min-w-0 flex-1"
            >
              <USelect
                v-model="familyId"
                :items="familyItems"
                class="w-full"
              />
            </UFormField>
            <UButton
              icon="i-lucide-chevron-left"
              color="neutral"
              variant="outline"
              :aria-label="t(`${KEY}.previous_family`)"
              :disabled="currentIndex <= 0"
              @click="step(-1)"
            />
            <UButton
              icon="i-lucide-chevron-right"
              color="neutral"
              variant="outline"
              :aria-label="t(`${KEY}.next_family`)"
              :disabled="currentIndex >= data.rows.length - 1"
              @click="step(1)"
            />
          </div>
          <section
            v-for="track in familyLevels(data, current.id)"
            :key="track.track"
            class="flex flex-col gap-2"
            :aria-label="trackLabel(track.track)"
          >
            <h3 class="text-sm font-medium text-muted">
              {{ trackLabel(track.track) }}
            </h3>
            <ul class="flex flex-col gap-2">
              <li
                v-for="entry in track.levels"
                :key="entry.level.id"
                class="flex flex-col gap-2 rounded-md border border-default p-3"
              >
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                  <span class="font-medium text-highlighted">{{ entry.level.name }}</span>
                  <span class="text-xs text-muted">
                    {{ entry.level.code }} · {{ t('huvela.org.structure.architecture.comparable_rank') }} {{ rankText(entry.level) }} ({{ t(`${KEY}.display_only`) }})
                  </span>
                </div>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    v-for="job in entry.jobs"
                    :key="job.id"
                    :label="job.title"
                    color="neutral"
                    variant="soft"
                    class="whitespace-normal text-start"
                    @click="openJob(job)"
                  />
                  <span
                    v-if="entry.jobs.length === 0"
                    class="text-dimmed"
                  >—<span class="sr-only">{{ t(`${KEY}.empty_cell`, { family: current.name, level: entry.level.name }) }}</span></span>
                </div>
                <div v-if="canManage">
                  <UButton
                    :label="t(`${KEY}.add_here`)"
                    :aria-label="t(`${KEY}.add_here_named`, { family: current.name, level: entry.level.name })"
                    icon="i-lucide-plus"
                    color="neutral"
                    variant="ghost"
                    @click="addToCurrent(entry.level)"
                  />
                </div>
              </li>
            </ul>
          </section>
        </div>

        <p
          id="org-job-matrix-note"
          class="text-xs text-muted"
        >
          {{ t(`${KEY}.rank_note`) }}
        </p>

        <div
          v-if="data.unplaced.length > 0"
          class="flex flex-col gap-2"
        >
          <p class="text-sm text-muted">
            {{ t(`${KEY}.unplaced`, { count: data.unplaced.length }, data.unplaced.length) }}
          </p>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-for="job in data.unplaced"
              :key="job.id"
              :label="job.title"
              color="neutral"
              variant="outline"
              class="whitespace-normal text-start"
              @click="openJob(job)"
            />
          </div>
        </div>
      </template>
    </HuvelaRegion>

    <USlideover
      v-model:open="detailOpen"
      :title="detailJob?.title ?? ''"
      :description="t(`${KEY}.detail_description`)"
    >
      <template #body>
        <JobDetail
          v-if="detailJob"
          :key="detailJob.id"
          :job-id="detailJob.id"
          :on="readOn"
          :can-manage="canManage"
          @changed="changed"
        />
      </template>
    </USlideover>
    <JobForm
      v-model:open="formOpen"
      :on="readOn"
      :preset="preset"
      @saved="changed"
    />
  </section>
</template>
