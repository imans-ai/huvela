<script setup lang="ts">
/**
 * The Validate step of a run: the staged rows with issues as a grid that marks the failing cell in
 * place (an icon and the issue's text, never colour alone), the count of rows per problem code as a
 * `SegmentedBar` whose segments filter the grid, and "Next error" (button, or `]`) that moves the
 * focus to the next row in error, turning the page when it must. From `@3xl` the grid is a table;
 * below it each row is a card, so nothing scrolls sideways.
 */
import { useEventListener, usePreferredReducedMotion } from '@vueuse/core';
import { computed, nextTick, ref, watch } from 'vue';
import { HuvelaRegion } from '../screens';
import { type Segment, type SegmentPattern, SegmentedBar } from '../visual';
import { isNextErrorKey, nextError } from './flow';
import { type PreviewRow, type RowIssue, type RunView, issueKey } from './forms';
import { useImportPreview } from './queries';

const props = defineProps<{ run: RunView }>();

const { t } = useI18n();
const motion = usePreferredReducedMotion();
const sheet = ref<string | null>(null);
const issue = ref<string | null>(null);
const cursors = ref<(number | null)[]>([null]);
const cursor = computed(() => cursors.value.at(-1) ?? null);
const active = ref(-1);
/** After turning the page for "Next error", focus the first error of the new page. */
let focusFirst = false;

watch([sheet, issue, () => props.run.version], () => {
  cursors.value = [null];
  active.value = -1;
});

const preview = useImportPreview(() => props.run.id, () => ({ sheet: sheet.value, filter: 'issues', cursor: cursor.value, issue: issue.value }));
const sheetItems = computed(() => (preview.data?.sheets ?? []).map(item => ({ value: item.code, label: t(item.labelKey) })));
const current = computed(() => preview.data?.sheets.find(item => item.code === preview.data?.sheet) ?? null);
const rows = computed<readonly PreviewRow[]>(() => preview.data?.rows ?? []);

const TONES = ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5', 'chart-6', 'chart-7', 'chart-8'] as const;
const PATTERNS: readonly (SegmentPattern | undefined)[] = [undefined, 'stripes', 'dots', 'cross'];

const segments = computed<Segment[]>(() => (current.value?.problems ?? []).map((problem, index) => ({
  key: problem.code,
  label: t(issueKey(problem)),
  count: problem.count,
  tone: TONES[index % TONES.length] ?? 'chart-1',
  pattern: PATTERNS[index % PATTERNS.length],
})));

const issueText = (item: RowIssue) => t(issueKey(item), { ...item.params });
const cellIssues = (row: PreviewRow, code: string) => row.issues.filter(item => item.column === code);
const rowIssues = (row: PreviewRow) => row.issues.filter(item => item.column === null || !(current.value?.columns ?? []).some(column => column.code === item.column));
const hasError = (row: PreviewRow) => row.issues.some(item => item.severity === 'error');
const iconOf = (item: RowIssue) => (item.severity === 'error' ? 'i-lucide-circle-x' : 'i-lucide-triangle-alert');

function cellText(row: PreviewRow, code: string): { text: string; withheld: boolean } {
  if (row.hidden.includes(code)) return { text: t('huvela.import.preview.withheld'), withheld: true };
  return { text: row.values[code] ?? '', withheld: false };
}

function chooseSheet(value: unknown) {
  sheet.value = typeof value === 'string' ? value : null;
  issue.value = null;
}

function previousPage() {
  cursors.value = cursors.value.slice(0, -1);
  active.value = -1;
}

function nextPage(next: number | null) {
  if (next === null) return;
  cursors.value = [...cursors.value, next];
  active.value = -1;
}

/** Focuses the row at `index` in whichever layout is showing. */
async function focusRow(index: number) {
  active.value = index;
  await nextTick();
  const found = Array.from(document.querySelectorAll<HTMLElement>(`[data-import-row="${index}"]`)).find(element => element.offsetParent !== null);
  found?.focus({ preventScroll: true });
  found?.scrollIntoView({ block: 'nearest', behavior: motion.value === 'reduce' ? 'auto' : 'smooth' });
}

/** Moves to the next row in error: on this page, else on the next one, else from the top again. */
async function goToNextError() {
  const index = nextError(rows.value, active.value);
  if (index !== null) {
    await focusRow(index);
    return;
  }
  const following = preview.data?.nextCursor ?? null;
  if (following !== null) {
    focusFirst = true;
    nextPage(following);
    return;
  }
  if (cursors.value.length > 1) {
    focusFirst = true;
    cursors.value = [null];
    active.value = -1;
    return;
  }
  const first = nextError(rows.value, -1);
  if (first !== null) await focusRow(first);
}

watch(rows, async () => {
  if (!focusFirst) return;
  focusFirst = false;
  const first = nextError(rows.value, -1);
  if (first !== null) await focusRow(first);
});

const anyError = computed(() => rows.value.some(hasError) || (preview.data?.nextCursor ?? null) !== null || cursors.value.length > 1);

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.getAttribute('role') === 'combobox';
}

useEventListener('keydown', (event: KeyboardEvent) => {
  if (!isNextErrorKey(event, typing(event.target))) return;
  event.preventDefault();
  void goToNextError();
});

const empty = computed(() => ({
  icon: 'i-lucide-circle-check',
  title: t('huvela.import.validation.empty.title'),
  description: t('huvela.import.validation.empty.description'),
}));
</script>

<template>
  <div class="@container flex flex-col gap-4">
    <UFormField
      v-if="sheetItems.length > 1"
      name="validation-sheet"
      :label="t('huvela.import.preview.sheet')"
    >
      <USelect
        :model-value="preview.data?.sheet ?? undefined"
        class="w-full @3xl:w-64"
        :items="sheetItems"
        @update:model-value="chooseSheet"
      />
    </UFormField>
    <section
      v-if="segments.length > 0"
      class="flex flex-col gap-2"
    >
      <p class="text-sm text-muted">
        {{ t('huvela.import.validation.problems_intro') }}
      </p>
      <SegmentedBar
        v-model:active="issue"
        :segments="segments"
        :label="t('huvela.import.validation.problems')"
      />
    </section>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p
        class="text-sm text-muted"
        role="status"
      >
        {{ issue ? t('huvela.import.validation.filtered', { problem: t(issueKey({ code: issue })) }) : t('huvela.import.validation.all_problems') }}
      </p>
      <UButton
        :label="t('huvela.import.validation.next_error')"
        icon="i-lucide-arrow-down-to-line"
        color="neutral"
        variant="outline"
        :disabled="!anyError"
        @click="goToNextError"
      >
        <template #trailing>
          <UKbd value="]" />
        </template>
      </UButton>
    </div>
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
        <template v-else>
          <div class="hidden @3xl:block">
            <table class="w-full border-collapse text-sm">
              <caption class="sr-only">
                {{ t('huvela.import.validation.caption') }}
              </caption>
              <thead>
                <tr class="border-b border-default text-start text-muted">
                  <th
                    scope="col"
                    class="px-3 py-2 text-start font-medium"
                  >
                    {{ t('huvela.import.preview.line') }}
                  </th>
                  <th
                    v-for="column in current?.columns ?? []"
                    :key="column.code"
                    scope="col"
                    class="px-3 py-2 text-start font-medium"
                  >
                    {{ t(column.headerKey) }}
                  </th>
                  <th
                    scope="col"
                    class="px-3 py-2 text-start font-medium"
                  >
                    {{ t('huvela.import.validation.row_issues') }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(row, index) in data.rows"
                  :key="row.position"
                  :data-import-row="index"
                  tabindex="-1"
                  class="border-b border-default align-top focus-visible:outline-2 focus-visible:outline-primary"
                  :class="active === index ? 'bg-elevated' : ''"
                  :aria-current="active === index ? 'true' : undefined"
                >
                  <th
                    scope="row"
                    class="px-3 py-2 text-start font-normal tabular-nums"
                  >
                    {{ row.line }}
                  </th>
                  <td
                    v-for="column in current?.columns ?? []"
                    :key="column.code"
                    class="px-3 py-2"
                    :class="cellIssues(row, column.code).length > 0 ? 'border-s-2 border-dashed border-error bg-error/5' : ''"
                  >
                    <span :class="cellText(row, column.code).withheld ? 'text-muted italic' : 'text-default'">
                      {{ cellText(row, column.code).text || '—' }}
                    </span>
                    <span
                      v-for="(found, position) in cellIssues(row, column.code)"
                      :key="position"
                      class="mt-1 flex items-start gap-1 text-xs"
                      :class="found.severity === 'error' ? 'text-error' : 'text-warning'"
                    >
                      <UIcon
                        :name="iconOf(found)"
                        class="mt-0.5 size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      {{ issueText(found) }}
                    </span>
                  </td>
                  <td class="px-3 py-2">
                    <span
                      v-for="(found, position) in rowIssues(row)"
                      :key="position"
                      class="flex items-start gap-1 text-xs"
                      :class="found.severity === 'error' ? 'text-error' : 'text-warning'"
                    >
                      <UIcon
                        :name="iconOf(found)"
                        class="mt-0.5 size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      {{ issueText(found) }}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <ul
            class="flex flex-col gap-2 @3xl:hidden"
            :aria-label="t('huvela.import.validation.caption')"
          >
            <li
              v-for="(row, index) in data.rows"
              :key="row.position"
              :data-import-row="index"
              tabindex="-1"
              class="flex flex-col gap-2 rounded-md border p-3 focus-visible:outline-2 focus-visible:outline-primary"
              :class="active === index ? 'border-primary bg-elevated' : 'border-default'"
              :aria-current="active === index ? 'true' : undefined"
            >
              <p class="font-medium text-highlighted">
                {{ t('huvela.import.validation.line', { line: row.line }) }}
              </p>
              <dl class="flex flex-col gap-2 text-sm">
                <div
                  v-for="column in current?.columns ?? []"
                  :key="column.code"
                  class="flex flex-col"
                  :class="cellIssues(row, column.code).length > 0 ? 'border-s-2 border-dashed border-error ps-2' : ''"
                >
                  <dt class="text-xs text-muted">
                    {{ t(column.headerKey) }}
                  </dt>
                  <dd :class="cellText(row, column.code).withheld ? 'text-muted italic' : 'text-default'">
                    {{ cellText(row, column.code).text || '—' }}
                  </dd>
                  <dd
                    v-for="(found, position) in cellIssues(row, column.code)"
                    :key="position"
                    class="flex items-start gap-1 text-xs"
                    :class="found.severity === 'error' ? 'text-error' : 'text-warning'"
                  >
                    <UIcon
                      :name="iconOf(found)"
                      class="mt-0.5 size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    {{ issueText(found) }}
                  </dd>
                </div>
              </dl>
              <p
                v-for="(found, position) in rowIssues(row)"
                :key="position"
                class="flex items-start gap-1 text-xs"
                :class="found.severity === 'error' ? 'text-error' : 'text-warning'"
              >
                <UIcon
                  :name="iconOf(found)"
                  class="mt-0.5 size-3.5 shrink-0"
                  aria-hidden="true"
                />
                {{ issueText(found) }}
              </p>
            </li>
          </ul>
          <div class="mt-4 flex justify-end gap-2">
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
      </template>
    </HuvelaRegion>
  </div>
</template>
