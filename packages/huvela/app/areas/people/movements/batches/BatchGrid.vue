<script setup lang="ts">
/**
 * The frozen membership of a batch as a grid: one row per person, one column per field the batch
 * changes, each changed cell `before → after` on a striped ground with an arrow and the words
 * "changed from … to …" for a screen reader, so colour never carries the change alone. Rows with
 * errors are pinned to the top and block submission; warnings and rows whose basis changed stay
 * inline. A `SegmentedBar` above counts the rows by status, and choosing a segment shows only those
 * rows. `]` moves the focus to the next row with an error. Under `@3xl` of the container each row
 * becomes a card.
 */
import { useEventListener } from '@vueuse/core';
import { computed, nextTick, ref } from 'vue';
import { type Segment, SegmentedBar } from '../../../../kernel/visual';
import { type GridCell, type GridColumn, type GridRow, ROW_STATUSES, type RowStatus, batchGrid, nextError, rowsWithStatus, statusCounts } from './grid';
import { type BatchRowView, type BatchView, plainValue } from './types';

const props = defineProps<{ view: BatchView; removing: boolean }>();
const emit = defineEmits<{ remove: [row: BatchRowView] }>();

const { t, te } = useI18n();
const root = ref<HTMLElement | null>(null);
const active = ref<string | null>(null);
const focused = ref<string | null>(null);

const grid = computed(() => batchGrid(props.view.rows));
const counts = computed(() => statusCounts(grid.value.rows));
const shown = computed(() => rowsWithStatus(grid.value.rows, (active.value as RowStatus | null) ?? null));
const canRemove = computed(() => props.view.can.editRows && props.view.rows.length > 1);

const STATUS = {
  error: { icon: 'i-lucide-circle-x', tone: 'chart-5', pattern: 'cross' },
  warning: { icon: 'i-lucide-triangle-alert', tone: 'chart-3', pattern: 'stripes' },
  ok: { icon: 'i-lucide-circle-check', tone: 'comparison', pattern: undefined },
} as const satisfies Record<RowStatus, { icon: string; tone: Segment['tone']; pattern: Segment['pattern'] }>;

const segments = computed<Segment[]>(() => ROW_STATUSES.map(status => ({
  key: status,
  label: t(`huvela.people.movements_batches.grid.status.${status}`),
  count: counts.value[status],
  tone: STATUS[status].tone,
  pattern: STATUS[status].pattern,
})));

const fieldLabel = (column: GridColumn): string => {
  const key = `huvela.people.movements_batches.grid.fields.${column.field}`;
  return te(key) ? t(key) : column.field;
};

/** A value as text: a unit by its name, another reference as "set", plain values as they are. */
function valueText(field: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'unitId' && typeof value === 'string') return props.view.unitNames[value] ?? t('huvela.people.movements_batches.preview.unit_unknown');
  if (/Ids?$/.test(field)) return t('huvela.people.movements_batches.grid.reference');
  return plainValue(value);
}

const cellOf = (row: GridRow, column: GridColumn): GridCell | undefined => row.cells[column.key];
const changedText = (column: GridColumn, cell: GridCell) => t('huvela.people.movements_batches.grid.changed', {
  field: fieldLabel(column),
  before: valueText(column.field, cell.before),
  after: valueText(column.field, cell.after),
});

/** `]` (outside a text field): the focus goes to the next row with an error. */
async function jump(): Promise<void> {
  const id = nextError(shown.value, focused.value);
  if (id === null) return;
  focused.value = id;
  await nextTick();
  // The grid and the cards both carry the row; only one of them is laid out.
  const visible = [...(root.value?.querySelectorAll<HTMLElement>(`[data-movement="${CSS.escape(id)}"]`) ?? [])].find(element => element.offsetParent !== null);
  visible?.focus();
  visible?.scrollIntoView({ block: 'nearest' });
}

useEventListener('keydown', (event: KeyboardEvent) => {
  if (event.key !== ']' || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target;
  if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select'))) return;
  event.preventDefault();
  void jump();
});
</script>

<template>
  <section
    ref="root"
    class="flex flex-col gap-4"
    :aria-label="t('huvela.people.movements_batches.preview.rows')"
  >
    <SegmentedBar
      v-model:active="active"
      :segments="segments"
      :label="t('huvela.people.movements_batches.grid.bar', { count: counts.total }, counts.total)"
    />
    <p
      v-if="counts.error > 0"
      class="flex flex-wrap items-center gap-2 text-sm text-muted"
    >
      <UKbd value="]" />
      {{ t('huvela.people.movements_batches.grid.jump') }}
    </p>

    <p
      v-if="shown.length === 0"
      class="text-sm text-muted"
    >
      {{ t('huvela.people.movements_batches.grid.none_with_status') }}
    </p>

    <!-- From @3xl: the grid. -->
    <div
      v-if="shown.length > 0"
      class="hidden overflow-x-auto @3xl:block"
    >
      <table class="w-full border-collapse text-sm">
        <caption class="sr-only">
          {{ t('huvela.people.movements_batches.preview.rows') }}
        </caption>
        <thead>
          <tr class="border-b border-default text-left">
            <th
              scope="col"
              class="p-2 font-medium text-highlighted"
            >
              {{ t('huvela.people.movements_batches.preview.columns.person') }}
            </th>
            <th
              v-for="column in grid.columns"
              :key="column.key"
              scope="col"
              class="p-2 font-medium text-highlighted"
            >
              <span class="block text-xs text-muted">{{ t(column.groupLabelKey) }}</span>
              {{ fieldLabel(column) }}
            </th>
            <th
              scope="col"
              class="p-2"
            >
              <span class="sr-only">{{ t('huvela.people.movements_batches.grid.actions') }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="item in shown"
            :key="item.row.movementId"
            :data-movement="item.row.movementId"
            tabindex="-1"
            class="border-b border-s-4 border-default align-top outline-none focus-visible:ring-2 focus-visible:ring-primary"
            :class="item.status === 'error' ? 'huvela-grid-error border-s-error bg-error/5' : 'border-s-transparent'"
            @focus="focused = item.row.movementId"
          >
            <th
              scope="row"
              class="p-2 text-left font-normal"
            >
              <span class="block font-medium text-highlighted">{{ item.row.displayName }}</span>
              <span class="block text-xs text-muted">{{ item.row.legalEntityName }}</span>
              <span
                v-for="(finding, index) in item.errors"
                :key="`e${index}`"
                class="mt-1 flex items-start gap-1 text-error"
              >
                <UIcon
                  :name="STATUS.error.icon"
                  class="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span><span class="font-medium">{{ t('huvela.people.movements_batches.grid.error') }}:</span> {{ t(finding.labelKey, finding.params ?? {}) }}</span>
              </span>
              <span
                v-for="(finding, index) in item.warnings"
                :key="`w${index}`"
                class="mt-1 flex items-start gap-1 text-warning"
              >
                <UIcon
                  :name="STATUS.warning.icon"
                  class="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span><span class="font-medium">{{ t('huvela.people.movements_batches.grid.warning') }}:</span> {{ t(finding.labelKey, finding.params ?? {}) }}</span>
              </span>
              <span
                v-if="item.row.stale"
                class="mt-1 flex items-start gap-1 text-warning"
              >
                <UIcon
                  name="i-lucide-history"
                  class="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                {{ t('huvela.people.movements_batches.preview.row_stale') }}
              </span>
              <span
                v-if="item.row.recordsOnly"
                class="mt-1 block text-xs text-muted"
              >{{ t('huvela.people.movements_batches.preview.records_only') }}</span>
            </th>
            <td
              v-for="column in grid.columns"
              :key="column.key"
              class="p-2"
            >
              <template v-if="cellOf(item, column)?.changed">
                <span
                  class="huvela-grid-changed flex flex-wrap items-center gap-1 rounded-sm px-2 py-1"
                  aria-hidden="true"
                >
                  <span class="text-muted">{{ valueText(column.field, cellOf(item, column)!.before) }}</span>
                  <UIcon
                    name="i-lucide-arrow-right"
                    class="size-4 shrink-0"
                  />
                  <span class="font-semibold text-highlighted">{{ valueText(column.field, cellOf(item, column)!.after) }}</span>
                </span>
                <span class="sr-only">{{ changedText(column, cellOf(item, column)!) }}</span>
              </template>
              <span
                v-else
                class="text-muted"
              >
                <span aria-hidden="true">=</span>
                <span class="sr-only">{{ t('huvela.people.movements_batches.grid.unchanged') }}</span>
              </span>
            </td>
            <td class="p-2">
              <div class="flex justify-end gap-2">
                <UButton
                  :label="t('huvela.people.movements_batches.preview.open_movement')"
                  :to="`/huvela/people/movements/${item.row.movementId}`"
                  color="neutral"
                  variant="outline"
                />
                <UButton
                  v-if="canRemove"
                  :label="t('huvela.people.movements_batches.preview.remove')"
                  :aria-label="t('huvela.people.movements_batches.preview.remove_named', { name: item.row.displayName })"
                  color="neutral"
                  variant="ghost"
                  :loading="removing"
                  @click="emit('remove', item.row)"
                />
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Below @3xl: one card per row. -->
    <ul
      v-if="shown.length > 0"
      class="flex flex-col gap-3 @3xl:hidden"
      :aria-label="t('huvela.people.movements_batches.preview.rows')"
    >
      <li
        v-for="item in shown"
        :key="item.row.movementId"
        :data-movement="item.row.movementId"
        tabindex="-1"
        class="flex flex-col gap-2 rounded-md border border-s-4 border-default p-3 outline-none focus-visible:ring-2 focus-visible:ring-primary"
        :class="item.status === 'error' ? 'huvela-grid-error border-s-error' : ''"
        @focus="focused = item.row.movementId"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="flex min-w-0 flex-col">
            <span class="font-medium text-highlighted">{{ item.row.displayName }}</span>
            <span class="text-sm text-muted">{{ item.row.legalEntityName }}</span>
          </div>
          <UBadge
            :label="t(`huvela.people.movements_batches.grid.status.${item.status}`)"
            :icon="STATUS[item.status].icon"
            :color="item.status === 'error' ? 'error' : item.status === 'warning' ? 'warning' : 'neutral'"
            variant="subtle"
          />
        </div>
        <ul
          v-if="item.errors.length + item.warnings.length > 0 || item.row.stale"
          class="flex flex-col gap-1 text-sm"
        >
          <li
            v-for="(finding, index) in item.errors"
            :key="`e${index}`"
            class="text-error"
          >
            {{ t(finding.labelKey, finding.params ?? {}) }}
          </li>
          <li
            v-for="(finding, index) in item.warnings"
            :key="`w${index}`"
            class="text-warning"
          >
            {{ t(finding.labelKey, finding.params ?? {}) }}
          </li>
          <li
            v-if="item.row.stale"
            class="text-warning"
          >
            {{ t('huvela.people.movements_batches.preview.row_stale') }}
          </li>
        </ul>
        <dl class="flex flex-col gap-1 text-sm">
          <template
            v-for="column in grid.columns"
            :key="column.key"
          >
            <div
              v-if="cellOf(item, column)?.changed"
              class="huvela-grid-changed flex flex-col rounded-sm px-2 py-1"
            >
              <dt class="text-xs text-muted">
                {{ t(column.groupLabelKey) }} · {{ fieldLabel(column) }}
              </dt>
              <dd
                class="flex flex-wrap items-center gap-1"
                :aria-label="changedText(column, cellOf(item, column)!)"
              >
                <span class="text-muted">{{ valueText(column.field, cellOf(item, column)!.before) }}</span>
                <UIcon
                  name="i-lucide-arrow-right"
                  class="size-4 shrink-0"
                  aria-hidden="true"
                />
                <span class="font-semibold text-highlighted">{{ valueText(column.field, cellOf(item, column)!.after) }}</span>
              </dd>
            </div>
          </template>
        </dl>
        <div class="flex flex-wrap gap-2">
          <UButton
            :label="t('huvela.people.movements_batches.preview.open_movement')"
            :to="`/huvela/people/movements/${item.row.movementId}`"
            color="neutral"
            variant="outline"
          />
          <UButton
            v-if="canRemove"
            :label="t('huvela.people.movements_batches.preview.remove')"
            :aria-label="t('huvela.people.movements_batches.preview.remove_named', { name: item.row.displayName })"
            color="neutral"
            variant="ghost"
            :loading="removing"
            @click="emit('remove', item.row)"
          />
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
/* A changed cell: a striped ground, so the change reads without colour. */
.huvela-grid-changed {
  background: repeating-linear-gradient(135deg, color-mix(in oklab, var(--ui-primary) 14%, transparent) 0 4px, transparent 4px 9px);
  outline: 1px solid color-mix(in oklab, var(--ui-primary) 35%, transparent);
}

/* A row with errors: a dashed edge besides its colour and icon. */
.huvela-grid-error {
  border-inline-start-style: dashed;
}
</style>
