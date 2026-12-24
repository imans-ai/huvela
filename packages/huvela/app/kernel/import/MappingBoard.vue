<script setup lang="ts">
/**
 * One file's mapping as two columns: the file's headers on the left, each with three sample values
 * and a select, the sheet's columns on the right with the required ones marked, and SVG connector
 * lines joining each pair. A header is dragged onto a column, or its select chooses one: the select
 * is the keyboard path and the phone layout (below `@3xl` the board is the list of headers alone).
 * Both only change the draft the parent holds; nothing is saved here.
 *
 * Connector positions are measured on render from the elements themselves and never stored.
 */
import { useResizeObserver } from '@vueuse/core';
import { type ComponentPublicInstance, computed, nextTick, onMounted, ref, watch } from 'vue';
import { connectorPath, edgeAnchor } from './flow';
import type { HeaderSample, SheetTemplate } from './forms';

const props = defineProps<{
  header: readonly string[];
  samples: readonly HeaderSample[] | null;
  columns: readonly (string | null)[];
  sheet: SheetTemplate;
  disabled: boolean;
}>();
const emit = defineEmits<{ connect: [header: number, column: string | null] }>();

const { t } = useI18n();

/** The select's value for "not imported": a select item cannot carry an empty value. */
const NONE = '__none__';

const board = ref<HTMLElement | null>(null);
const headerEls = new Map<number, HTMLElement>();
const columnEls = new Map<string, HTMLElement>();
const lines = ref<{ key: string; d: string }[]>([]);
const dragging = ref<number | null>(null);
const target = ref<string | null>(null);

const columnItems = computed(() => [
  { value: NONE, label: t('huvela.import.mapping.ignored') },
  ...props.sheet.columns.map(column => ({
    value: column.code,
    label: column.required ? t('huvela.import.mapping.required_item', { column: t(column.headerKey) }) : t(column.headerKey),
  })),
]);

/** The header feeding each of the sheet's columns, by column code. */
const fedBy = computed(() => {
  const found = new Map<string, number>();
  props.columns.forEach((code, index) => {
    if (code !== null) found.set(code, index);
  });
  return found;
});

function keepHeader(index: number, el: Element | ComponentPublicInstance | null) {
  if (el instanceof HTMLElement) headerEls.set(index, el);
  else headerEls.delete(index);
}

function keepColumn(code: string, el: Element | ComponentPublicInstance | null) {
  if (el instanceof HTMLElement) columnEls.set(code, el);
  else columnEls.delete(code);
}

/** The header feeding a column, by name. */
const headerFeeding = (code: string) => {
  const index = fedBy.value.get(code);
  return index === undefined ? '' : props.header[index] ?? '';
};

function measure() {
  const root = board.value;
  if (!root) return;
  const origin = root.getBoundingClientRect();
  lines.value = props.columns.flatMap((code, index) => {
    const from = headerEls.get(index);
    const to = code === null ? undefined : columnEls.get(code);
    if (!from || !to || to.offsetParent === null) return [];
    return [{ key: `${index}:${code}`, d: connectorPath(edgeAnchor(from.getBoundingClientRect(), origin, 'right'), edgeAnchor(to.getBoundingClientRect(), origin, 'left')) }];
  });
}

useResizeObserver(board, measure);
onMounted(measure);
watch(() => [props.columns, props.samples], () => nextTick(measure), { deep: true });

function choose(index: number, value: unknown) {
  const code = typeof value === 'string' && value !== NONE ? value : null;
  emit('connect', index, code);
}

function onDragStart(event: DragEvent, index: number) {
  if (props.disabled) return;
  dragging.value = index;
  event.dataTransfer?.setData('text/plain', props.header[index] ?? '');
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'link';
}

function onDragEnd() {
  dragging.value = null;
  target.value = null;
}

function onDrop(code: string) {
  if (dragging.value !== null && !props.disabled) emit('connect', dragging.value, code);
  onDragEnd();
}

function sampleText(index: number): string | null {
  const sample = props.samples?.[index];
  if (!sample) return null;
  if (sample.withheld) return null;
  return sample.values.length > 0 ? sample.values.join(' · ') : t('huvela.import.mapping.no_values');
}
</script>

<template>
  <div class="@container">
    <div
      ref="board"
      class="relative flex flex-col gap-4 @3xl:grid @3xl:grid-cols-5 @3xl:gap-0"
    >
      <svg
        class="pointer-events-none absolute inset-0 hidden size-full @3xl:block"
        aria-hidden="true"
      >
        <path
          v-for="line in lines"
          :key="line.key"
          :d="line.d"
          fill="none"
          stroke="var(--ui-primary)"
          stroke-width="2"
        />
      </svg>
      <ul
        class="flex flex-col gap-2 @3xl:col-span-2"
        :aria-label="t('huvela.import.mapping.headers_caption')"
      >
        <li
          v-for="(name, index) in header"
          :key="index"
          :ref="(el) => keepHeader(index, el)"
          class="flex flex-col gap-2 rounded-md border bg-default p-3"
          :class="dragging === index ? 'border-primary' : 'border-default'"
          :draggable="!disabled"
          @dragstart="onDragStart($event, index)"
          @dragend="onDragEnd"
        >
          <div class="flex items-center gap-2">
            <UIcon
              v-if="!disabled"
              name="i-lucide-grip-vertical"
              class="hidden size-4 shrink-0 cursor-grab text-dimmed @3xl:block"
              aria-hidden="true"
            />
            <span class="min-w-0 truncate font-medium text-highlighted">{{ name }}</span>
            <span
              v-if="columns[index]"
              class="ms-auto flex shrink-0 items-center gap-1 text-xs text-muted"
            >
              <UIcon
                name="i-lucide-link"
                class="size-3.5"
                aria-hidden="true"
              />
              {{ t('huvela.import.mapping.connected') }}
            </span>
          </div>
          <p
            v-if="sampleText(index) !== null"
            class="truncate text-sm text-muted"
            :title="sampleText(index) ?? undefined"
          >
            {{ sampleText(index) }}
          </p>
          <p
            v-else-if="samples?.[index]?.withheld"
            class="flex items-center gap-1 text-sm text-muted italic"
          >
            <UIcon
              name="i-lucide-eye-off"
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            {{ t('huvela.import.mapping.samples_withheld') }}
          </p>
          <USelect
            :model-value="columns[index] ?? NONE"
            class="w-full"
            :items="columnItems"
            :aria-label="t('huvela.import.mapping.column_for', { header: name })"
            :disabled="disabled"
            @update:model-value="(value) => choose(index, value)"
          />
        </li>
      </ul>
      <ul
        class="hidden flex-col gap-2 @3xl:col-span-2 @3xl:col-start-4 @3xl:flex"
        :aria-label="t('huvela.import.mapping.columns_caption')"
      >
        <li
          v-for="column in sheet.columns"
          :key="column.code"
          :ref="(el) => keepColumn(column.code, el)"
          class="flex min-h-16 flex-col justify-center gap-1 rounded-md border p-3"
          :class="target === column.code
            ? 'border-primary bg-primary/10'
            : column.required && !fedBy.has(column.code)
              ? 'border-dashed border-error'
              : 'border-default bg-default'"
          @dragover.prevent="target = column.code"
          @dragleave="target = target === column.code ? null : target"
          @drop.prevent="onDrop(column.code)"
        >
          <div class="flex items-center gap-2">
            <span class="font-medium text-highlighted">{{ t(column.headerKey) }}</span>
            <span class="text-xs text-dimmed">[{{ column.code }}]</span>
            <UBadge
              v-if="column.required"
              class="ms-auto"
              :label="t('huvela.import.mapping.required')"
              color="neutral"
              variant="outline"
            />
          </div>
          <p
            v-if="fedBy.has(column.code)"
            class="flex items-center gap-1 text-sm text-muted"
          >
            <UIcon
              name="i-lucide-link"
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            {{ t('huvela.import.mapping.fed_by', { header: headerFeeding(column.code) }) }}
          </p>
          <p
            v-else-if="column.required"
            class="flex items-center gap-1 text-sm text-error"
          >
            <UIcon
              name="i-lucide-circle-alert"
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            {{ t('huvela.import.mapping.missing_here') }}
          </p>
          <p
            v-else
            class="text-sm text-dimmed"
          >
            {{ t('huvela.import.mapping.not_connected') }}
          </p>
        </li>
      </ul>
    </div>
    <p
      v-if="!disabled"
      class="mt-2 hidden text-sm text-muted @3xl:block"
    >
      {{ t('huvela.import.mapping.drag_hint') }}
    </p>
  </div>
</template>
