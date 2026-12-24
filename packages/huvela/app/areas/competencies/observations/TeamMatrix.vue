<script setup lang="ts">
/**
 * The team matrix (ADR 0120): my current reports as rows and the knowledge and skill competencies
 * they are expected to hold, were assessed on or observed in as columns, with Certifications as
 * extra columns once `learning` answers. Each cell shows the level, its state against the expected
 * level and where the level came from; its popover has the latest assessment with source and date,
 * the Observations, and the action to assess directly. Column headers carry coverage counts ("3 at
 * level 2 or above"). Rows are alphabetical, carry no total and cannot be sorted; there is no
 * export. The second view lists each report with their gaps as labelled chips, which is also the
 * phone layout.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { type HeatGridAxis, type HeatGridCell, type HeatGridState, HeatGrid, defineBins } from '../../../kernel/visual';
import { localized } from '../model';
import DirectAssessmentForm from './DirectAssessmentForm.vue';
import ObservationList from './ObservationList.vue';
import { CELL_STATES, type MatrixCell, type MatrixColumn, type MatrixRow, type TeamMatrix, coverageAtThreshold, gapsOf, sourceIcon } from './model';
import { useTeamMatrix } from './queries';

const { t, locale } = useI18n();
const format = useImansFormat();
const matrix = useTeamMatrix();
const view = ref<'grid' | 'list'>('grid');
const BINS = defineBins([1]);
const CERTIFICATION = 'certification:';

const STATE_ICONS: Readonly<Record<string, string>> = {
  met: 'i-lucide-circle-check',
  below: 'i-lucide-circle-arrow-down',
  not_assessed: 'i-lucide-circle-dashed',
  not_expected: 'i-lucide-circle-dot',
  incomparable: 'i-lucide-circle-slash',
  hidden: 'i-lucide-eye-off',
};

const states = computed<Record<string, HeatGridState>>(() => ({
  ...Object.fromEntries(CELL_STATES.map(state => [state, { label: t(`huvela.competencies.matrix.states.${state}`), icon: STATE_ICONS[state] }])),
  ...Object.fromEntries(['held', 'expiring', 'expired', 'not_held', 'unknown'].map(state => [
    `${CERTIFICATION}${state}`,
    { label: t(`huvela.competencies.matrix.certification_states.${state}`), icon: state === 'held' ? 'i-lucide-badge-check' : 'i-lucide-badge' },
  ])),
}));

function columnLabel(column: MatrixColumn): string {
  const name = localized(column.name, locale.value);
  const coverage = coverageAtThreshold(column);
  if (!coverage) return t('huvela.competencies.matrix.column_assessed', { name, n: column.coverage.assessed }, column.coverage.assessed);
  return t('huvela.competencies.matrix.column_coverage', { name, n: coverage.count, level: coverage.level }, coverage.count);
}

const axes = (data: TeamMatrix) => ({
  rows: data.rows.map((row): HeatGridAxis => ({ key: row.relationshipId, label: row.name })),
  columns: [
    ...data.columns.map((column): HeatGridAxis => ({ key: column.competencyId, label: columnLabel(column) })),
    ...(data.certificationColumns ?? []).map((column): HeatGridAxis => ({
      key: `${CERTIFICATION}${column.code}`,
      label: t('huvela.competencies.matrix.certification_column', { name: column.label, n: column.held }, column.held),
    })),
  ],
});

function cellsOf(data: TeamMatrix): HeatGridCell[] {
  return data.rows.flatMap(row => [
    ...row.cells.map((cell): HeatGridCell => ({
      row: row.relationshipId,
      column: cell.competencyId,
      state: cell.state,
      ...(cell.state === 'hidden' ? { hiddenReason: t('huvela.competencies.matrix.hidden_reason') } : {}),
    })),
    ...row.certifications.map((item): HeatGridCell => ({ row: row.relationshipId, column: `${CERTIFICATION}${item.code}`, state: `${CERTIFICATION}${item.state}` })),
  ]);
}

function find(data: TeamMatrix, rowKey: string, columnKey: string): { row: MatrixRow; column: MatrixColumn; cell: MatrixCell } | null {
  const row = data.rows.find(item => item.relationshipId === rowKey);
  const index = data.columns.findIndex(item => item.competencyId === columnKey);
  const column = data.columns[index];
  const cell = row?.cells[index];
  return row && column && cell ? { row, column, cell } : null;
}

function levelText(cell: MatrixCell): string {
  if (cell.assessed) return t('huvela.competencies.levels.numbered', { level: cell.assessed.level, name: localized(cell.assessed.levelName, locale.value) });
  return t(`huvela.competencies.matrix.states.${cell.state}`);
}

const assessing = ref<{ row: MatrixRow; column: MatrixColumn } | null>(null);
const formOpen = ref(false);

function assess(row: MatrixRow, column: MatrixColumn) {
  assessing.value = { row, column };
  formOpen.value = true;
}
</script>

<template>
  <HuvelaRegion
    :query="matrix"
    :empty="{ icon: 'i-lucide-grid-3x3', title: t('huvela.competencies.matrix.empty.title'), description: t('huvela.competencies.matrix.empty.description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <p class="text-sm text-muted">
            {{ t('huvela.competencies.matrix.intro', { date: format.date(data.on) }) }}
          </p>
          <div
            class="flex gap-2"
            role="group"
            :aria-label="t('huvela.competencies.matrix.view_label')"
          >
            <UButton
              :label="t('huvela.competencies.matrix.view_grid')"
              icon="i-lucide-grid-3x3"
              :color="view === 'grid' ? 'primary' : 'neutral'"
              :variant="view === 'grid' ? 'solid' : 'outline'"
              :aria-pressed="view === 'grid'"
              @click="view = 'grid'"
            />
            <UButton
              :label="t('huvela.competencies.matrix.view_list')"
              icon="i-lucide-list"
              :color="view === 'list' ? 'primary' : 'neutral'"
              :variant="view === 'list' ? 'solid' : 'outline'"
              :aria-pressed="view === 'list'"
              @click="view = 'list'"
            />
          </div>
        </div>
        <UAlert
          v-if="data.assessedHidden"
          color="neutral"
          variant="subtle"
          icon="i-lucide-eye-off"
          :title="t('huvela.competencies.standing.hidden_title')"
          :description="t('huvela.competencies.standing.hidden_description')"
        />
        <UAlert
          v-if="data.certificationColumns === null"
          color="neutral"
          variant="subtle"
          icon="i-lucide-badge-info"
          :title="t('huvela.competencies.matrix.certifications_unavailable')"
        />

        <HeatGrid
          v-if="view === 'grid'"
          :rows="axes(data).rows"
          :columns="axes(data).columns"
          :cells="cellsOf(data)"
          :bins="BINS"
          :states="states"
          :caption="t('huvela.competencies.matrix.caption')"
        >
          <template #cell="{ cell }">
            <span
              v-if="find(data, cell.row, cell.column)"
              class="flex items-center gap-1"
            >
              <UIcon
                :name="STATE_ICONS[find(data, cell.row, cell.column)!.cell.state] ?? 'i-lucide-circle'"
                class="size-4 shrink-0"
                aria-hidden="true"
              />
              <span class="rounded-sm bg-default/80 px-1">{{ levelText(find(data, cell.row, cell.column)!.cell) }}</span>
              <UIcon
                v-if="find(data, cell.row, cell.column)!.cell.assessed"
                :name="sourceIcon(find(data, cell.row, cell.column)!.cell.assessed!.source.kind)"
                class="size-4 shrink-0 text-muted"
                aria-hidden="true"
              />
            </span>
            <span v-else>{{ states[cell.state ?? '']?.label ?? '—' }}</span>
          </template>
          <template #popover="{ cell }">
            <template v-if="find(data, cell.row, cell.column)">
              <p class="font-medium text-highlighted">
                {{ find(data, cell.row, cell.column)!.row.name }} · {{ localized(find(data, cell.row, cell.column)!.column.name, locale) }}
              </p>
              <p v-if="find(data, cell.row, cell.column)!.cell.expectedLevel !== null">
                {{ t('huvela.competencies.matrix.expected', { level: find(data, cell.row, cell.column)!.cell.expectedLevel, name: localized(find(data, cell.row, cell.column)!.cell.expectedLevelName, locale) }) }}
              </p>
              <template v-if="find(data, cell.row, cell.column)!.cell.assessed">
                <p>
                  {{ t('huvela.competencies.matrix.latest', {
                    level: levelText(find(data, cell.row, cell.column)!.cell),
                    source: t(`huvela.competencies.sources.${find(data, cell.row, cell.column)!.cell.assessed!.source.kind}`),
                    date: format.date(find(data, cell.row, cell.column)!.cell.assessed!.assessedOn),
                  }) }}
                </p>
                <p
                  v-if="find(data, cell.row, cell.column)!.cell.assessed!.note"
                  class="text-muted"
                >
                  {{ find(data, cell.row, cell.column)!.cell.assessed!.note }}
                </p>
              </template>
              <ObservationList :observations="find(data, cell.row, cell.column)!.cell.observations" />
              <UButton
                :label="t('huvela.competencies.direct.action')"
                icon="i-lucide-user-check"
                class="self-start"
                @click="assess(find(data, cell.row, cell.column)!.row, find(data, cell.row, cell.column)!.column)"
              />
            </template>
          </template>
        </HeatGrid>

        <ul
          v-else
          class="flex flex-col gap-3"
          :aria-label="t('huvela.competencies.matrix.list_caption')"
        >
          <li
            v-for="row in data.rows"
            :key="row.relationshipId"
            class="flex min-h-16 flex-col gap-2 rounded-md border border-default p-3"
          >
            <p class="font-medium text-highlighted">
              {{ row.name }}
            </p>
            <div
              v-if="gapsOf(row, data.columns).length > 0"
              class="flex flex-wrap gap-2"
            >
              <UButton
                v-for="gap in gapsOf(row, data.columns)"
                :key="gap.column.competencyId"
                :label="t('huvela.competencies.matrix.gap_chip', { name: localized(gap.column.name, locale), state: t(`huvela.competencies.matrix.states.${gap.cell.state}`) })"
                :icon="STATE_ICONS[gap.cell.state]"
                color="neutral"
                variant="outline"
                @click="assess(row, gap.column)"
              />
            </div>
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('huvela.competencies.matrix.no_gaps') }}
            </p>
          </li>
        </ul>
      </div>
      <DirectAssessmentForm
        v-model:open="formOpen"
        :relationship-id="assessing?.row.relationshipId ?? ''"
        :person-name="assessing?.row.name ?? ''"
        :competency="assessing?.column ?? null"
        @saved="matrix.refresh()"
      />
    </template>
  </HuvelaRegion>
</template>
