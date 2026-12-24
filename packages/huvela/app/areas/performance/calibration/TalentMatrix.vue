<script setup lang="ts">
import { computed } from 'vue';
import { HeatGrid } from '../../../kernel/visual';
import { localized } from '../reviews/form-model';
import type { MatrixView } from './queries';

const props = defineProps<{ matrix: MatrixView }>();
const { t, locale } = useI18n();
const axes = (values: MatrixView['definition']['rows']) => values.map(axis => ({ key: axis.code, label: axis.name ? localized(axis.name, locale.value) : axis.code }));
const rows = computed(() => axes(props.matrix.definition.rows));
const columns = computed(() => axes(props.matrix.definition.columns));
const cells = computed(() => props.matrix.definition.cells.map(cell => ({ ...cell,
  entries: props.matrix.entries.filter(entry => entry.placement.state === 'placed' && entry.placement.row === cell.row && entry.placement.column === cell.column),
})));
const grid = computed(() => cells.value.map(cell => ({ row: cell.row, column: cell.column, value: cell.entries.length })));
const unplaced = computed(() => props.matrix.entries.filter(row => row.placement.state === 'unplaced'));
</script>

<template>
  <section class="flex flex-col gap-4">
    <h2 class="text-lg font-semibold">
      {{ localized(matrix.name, locale) }}
    </h2>
    <HeatGrid
      :rows="rows"
      :columns="columns"
      :cells="grid"
      :bins="{ thresholds: [1, 3, 6] }"
      :caption="localized(matrix.name, locale)"
    />
    <details
      v-for="cell in cells"
      :key="`${cell.row}:${cell.column}`"
    >
      <summary class="min-h-16 cursor-pointer content-center">
        {{ localized(cell.name, locale) }} · {{ cell.entries.length }}
      </summary>
      <p
        v-if="cell.caption"
        class="text-sm text-muted"
      >
        {{ localized(cell.caption, locale) }}
      </p>
      <ul class="flex flex-col gap-2">
        <li
          v-for="person in cell.entries"
          :key="person.reviewId"
        >
          {{ person.name }}
          <UBadge
            v-if="person.stale"
            color="neutral"
            variant="subtle"
            :label="t('huvela.performance.calibration.stale')"
          />
        </li>
      </ul>
    </details>
    <details v-if="unplaced.length > 0">
      <summary class="min-h-16 cursor-pointer content-center">
        {{ t('huvela.performance.calibration.unplaced') }} · {{ unplaced.length }}
      </summary>
      <ul>
        <li
          v-for="person in unplaced"
          :key="person.reviewId"
        >
          {{ person.name }}
        </li>
      </ul>
    </details>
  </section>
</template>
