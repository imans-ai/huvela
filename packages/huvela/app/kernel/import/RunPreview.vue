<script setup lang="ts">
/**
 * The Preview step of a run: what committing would do, in three tabs (to create, to update,
 * unchanged) each with its count, read from the staged rows of a sheet a page at a time. An updated
 * row is a `DiffPane` at field level (before and after, marked by a pattern, an icon and text); the
 * other rows show their values, as a table from `@3xl` and cards below. A column the viewer's
 * access does not cover reads "Withheld", never empty.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../screens';
import { type DiffGroup, DiffPane } from '../visual';
import type { PreviewRow, RowAction, RunView } from './forms';
import { useImportPreview } from './queries';

const props = defineProps<{ run: RunView }>();

const { t } = useI18n();
const sheet = ref<string | null>(null);
/** The tab a run opens on: its updates first, as they need the closest look, then its creations. */
function firstTab(): RowAction {
  if (props.run.counts.update > 0) return 'update';
  return props.run.counts.create > 0 ? 'create' : 'unchanged';
}
const tab = ref<RowAction>(firstTab());
const cursors = ref<(number | null)[]>([null]);
const cursor = computed(() => cursors.value.at(-1) ?? null);

watch([sheet, tab, () => props.run.version], () => {
  cursors.value = [null];
});

const preview = useImportPreview(() => props.run.id, () => ({ sheet: sheet.value, filter: tab.value, cursor: cursor.value }));
const sheetItems = computed(() => (preview.data?.sheets ?? []).map(item => ({ value: item.code, label: t(item.labelKey) })));
const current = computed(() => preview.data?.sheets.find(item => item.code === preview.data?.sheet) ?? null);
/** The counts of the sheet shown, or of the run until the first page arrives. */
const counts = computed(() => current.value?.counts ?? props.run.counts);

const ACTIONS: readonly RowAction[] = ['create', 'update', 'unchanged'];
const tabs = computed(() => ACTIONS.map(action => ({
  value: action,
  label: t(`huvela.import.preview.tabs.${action}`),
  badge: { label: String(counts.value[action]), color: 'neutral' as const, variant: 'subtle' as const },
})));

function chooseTab(value: string | number) {
  const found = ACTIONS.find(action => action === value);
  if (found) tab.value = found;
}

function chooseSheet(value: unknown) {
  sheet.value = typeof value === 'string' ? value : null;
}

function previousPage() {
  cursors.value = cursors.value.slice(0, -1);
}

function nextPage(next: number | null) {
  if (next !== null) cursors.value = [...cursors.value, next];
}

const withheld = computed(() => t('huvela.import.preview.withheld'));

function valueOf(row: PreviewRow, code: string): string {
  if (row.hidden.includes(code)) return withheld.value;
  return row.values[code] ?? '—';
}

/** An updated row as one group of the diff: every column, before and after. */
function diffOf(row: PreviewRow): DiffGroup[] {
  return [{
    key: String(row.position),
    label: t('huvela.import.preview.row_label', { line: row.line, file: row.fileName }),
    rows: (current.value?.columns ?? []).map((column) => {
      if (row.hidden.includes(column.code)) return { label: t(column.headerKey), before: withheld.value, after: withheld.value, changed: false };
      const change = row.changes?.[column.code];
      if (change) return { label: t(column.headerKey), before: change.from, after: change.to, changed: true };
      const value = row.values[column.code] ?? null;
      return { label: t(column.headerKey), before: value, after: value, changed: false };
    }),
  }];
}

const columns = computed(() => [
  { accessorKey: 'line', header: t('huvela.import.preview.line') },
  ...(current.value?.columns ?? []).map(column => ({ id: `value:${column.code}`, header: t(column.headerKey) })),
]);

const empty = computed(() => ({
  icon: 'i-lucide-list-checks',
  title: t('huvela.import.preview.empty.title'),
  description: t(`huvela.import.preview.empty.${tab.value}`),
}));
</script>

<template>
  <div class="@container flex flex-col gap-4">
    <UFormField
      v-if="sheetItems.length > 1"
      name="preview-sheet"
      :label="t('huvela.import.preview.sheet')"
    >
      <USelect
        :model-value="preview.data?.sheet ?? undefined"
        class="w-full @3xl:w-64"
        :items="sheetItems"
        @update:model-value="chooseSheet"
      />
    </UFormField>
    <UTabs
      :model-value="tab"
      :items="tabs"
      :content="false"
      variant="link"
      class="w-full"
      @update:model-value="chooseTab"
    />
    <HuvelaRegion
      :query="preview"
      :empty="empty"
    >
      <template #default="{ data }">
        <UAlert
          v-if="data.disposed"
          color="neutral"
          variant="subtle"
          icon="i-lucide-archive"
          :title="t('huvela.import.preview.disposed')"
        />
        <div
          v-else-if="tab === 'update'"
          class="flex flex-col gap-2"
        >
          <DiffPane
            v-for="row in data.rows"
            :key="row.position"
            :groups="diffOf(row)"
            :collapsed-unchanged="false"
            :before-label="t('huvela.import.preview.before')"
            :after-label="t('huvela.import.preview.after')"
          />
        </div>
        <HuvelaTable
          v-else
          :data="data.rows"
          :caption="t('huvela.import.preview.caption')"
        >
          <template #table>
            <UTable
              :data="[...data.rows]"
              :columns="columns"
              :caption="t('huvela.import.preview.caption')"
            >
              <template #line-cell="{ row }">
                <span class="tabular-nums">
                  {{ row.original.line }}
                </span>
              </template>
              <template
                v-for="column in current?.columns ?? []"
                :key="column.code"
                #[`value:${column.code}-cell`]="{ row }"
              >
                <span :class="row.original.hidden.includes(column.code) ? 'text-muted italic' : ''">
                  {{ valueOf(row.original, column.code) }}
                </span>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <p class="font-medium text-highlighted">
              {{ t('huvela.import.preview.row_label', { line: row.line, file: row.fileName }) }}
            </p>
            <dl class="mt-2 flex flex-col gap-2 text-sm">
              <div
                v-for="column in current?.columns ?? []"
                :key="column.code"
              >
                <dt class="text-xs text-muted">
                  {{ t(column.headerKey) }}
                </dt>
                <dd :class="row.hidden.includes(column.code) ? 'text-muted italic' : 'text-default'">
                  {{ valueOf(row, column.code) }}
                </dd>
              </div>
            </dl>
          </template>
        </HuvelaTable>
        <div
          v-if="!data.disposed"
          class="mt-4 flex justify-end gap-2"
        >
          <UButton
            :label="t('huvela.import.preview.previous')"
            icon="i-lucide-chevron-left"
            color="neutral"
            variant="outline"
            :disabled="cursors.length <= 1"
            @click="previousPage"
          />
          <UButton
            :label="t('huvela.import.preview.next')"
            trailing-icon="i-lucide-chevron-right"
            color="neutral"
            variant="outline"
            :disabled="data.nextCursor === null"
            @click="nextPage(data.nextCursor)"
          />
        </div>
      </template>
    </HuvelaRegion>
  </div>
</template>
