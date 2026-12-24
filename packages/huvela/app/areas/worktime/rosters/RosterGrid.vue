<script setup lang="ts">
/**
 * One week of a roster: people as rows, days as columns, a shift chip per cell and a validation
 * badge from the last check. A palette chooses the brush (a Shift Template, standby, rest or
 * clear); a click or a drag across cells paints it, "copy last week" fills a row. Keyboard: the
 * arrows move, a number picks a template and a letter rest (`R`) or standby (`S`), each applied to
 * the focused cell, `Del` clears, `Enter` paints the current brush.
 *
 * Painting changes the page's draft only (`v-model:draft`); saving and publishing are the writes.
 * Below `@3xl` the week is a list by day whose rows apply the brush on a tap.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useFindingText } from './copy';
import {
  type Brush, type Draft, MAX_HOTKEYS, cellCode, cellKey, copyPreviousWeek, findingsByCell, hotkeyBrush, moveFocus, paint, rowKey, sameBrush, worstSeverity,
} from './grid';
import type { DraftShiftInput, FindingSeverity, RosterFinding, RosterMemberRow, RosterTemplate } from './types';

const props = withDefaults(defineProps<{
  rows: RosterMemberRow[];
  /** The dates shown, one week. */
  days: string[];
  templates: RosterTemplate[];
  findings?: RosterFinding[];
  readonly?: boolean;
}>(), { findings: () => [], readonly: false });

const draft = defineModel<Draft>('draft', { required: true });

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.rosters';

const brush = ref<Brush>(props.templates[0] ? { kind: 'work', templateId: props.templates[0].id } : { kind: 'rest' });
const root = ref<HTMLElement | null>(null);
const focus = ref({ row: 0, col: 0 });
const painting = ref(false);

const words = computed(() => ({ rest: t(`${KEY}.kinds.rest_short`), standby: t(`${KEY}.kinds.standby_short`), work: t(`${KEY}.kinds.work_short`) }));
const memberDates = computed(() => new Map(props.rows.map(row => [row.relationshipId, new Set(row.memberDates)])));
const byCell = computed(() => findingsByCell(props.findings));

interface PaletteItem {
  key: string;
  brush: Brush;
  label: string;
  hotkey: string | null;
  icon: string;
}

const palette = computed<PaletteItem[]>(() => [
  ...props.templates.map((template, index) => ({
    key: template.id,
    brush: { kind: 'work', templateId: template.id } as Brush,
    label: template.name,
    hotkey: index < MAX_HOTKEYS ? String(index + 1) : null,
    icon: 'i-lucide-briefcase',
  })),
  { key: 'standby', brush: { kind: 'standby' }, label: t(`${KEY}.grid.brush_standby`), hotkey: 'S', icon: 'i-lucide-phone' },
  { key: 'rest', brush: { kind: 'rest' }, label: t(`${KEY}.grid.brush_rest`), hotkey: 'R', icon: 'i-lucide-moon' },
  { key: 'clear', brush: { kind: 'clear' }, label: t(`${KEY}.grid.brush_clear`), hotkey: 'Del', icon: 'i-lucide-eraser' },
]);

const dayFormat = computed(() => new Intl.DateTimeFormat(locale.value, { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }));
const longDayFormat = computed(() => new Intl.DateTimeFormat(locale.value, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }));
const dayLabel = (date: string) => dayFormat.value.format(new Date(`${date}T00:00:00Z`));
const longDayLabel = (date: string) => longDayFormat.value.format(new Date(`${date}T00:00:00Z`));

const shiftAt = (row: RosterMemberRow, date: string): DraftShiftInput | undefined => draft.value.get(cellKey(row.relationshipId, date));
const isMember = (row: RosterMemberRow, date: string) => memberDates.value.get(row.relationshipId)?.has(date) ?? false;
const codeAt = (row: RosterMemberRow, date: string) => cellCode(shiftAt(row, date), props.templates, words.value);

function shiftName(shift: DraftShiftInput | undefined): string {
  if (!shift) return t(`${KEY}.grid.empty_cell`);
  if (shift.kind === 'work') {
    const template = props.templates.find(item => item.id === shift.templateId);
    return template?.name ?? t(`${KEY}.kinds.work`);
  }
  return t(`${KEY}.kinds.${shift.kind}`);
}

const findingText = useFindingText();

const cellFindings = (row: RosterMemberRow, date: string) => byCell.value.get(cellKey(row.relationshipId, date)) ?? [];
const rowFindings = (row: RosterMemberRow) => byCell.value.get(rowKey(row.relationshipId)) ?? [];

const SEVERITY_ICON: Readonly<Record<FindingSeverity, string>> = { block: 'i-lucide-octagon-x', warn: 'i-lucide-triangle-alert', info: 'i-lucide-info' };
const SEVERITY_TEXT: Readonly<Record<FindingSeverity, string>> = { block: 'text-error', warn: 'text-warning', info: 'text-info' };

function cellLabel(row: RosterMemberRow, date: string): string {
  const parts = [row.name ?? t(`${KEY}.grid.unnamed`), longDayLabel(date), isMember(row, date) ? shiftName(shiftAt(row, date)) : t(`${KEY}.grid.not_member`)];
  for (const finding of cellFindings(row, date)) parts.push(findingText(finding));
  return parts.join(' · ');
}

function cellClass(row: RosterMemberRow, date: string): string {
  if (!isMember(row, date)) return 'bg-muted text-dimmed cursor-not-allowed';
  const shift = shiftAt(row, date);
  if (!shift) return 'border border-dashed border-default text-dimmed';
  if (shift.kind === 'work') return 'bg-primary/10 text-highlighted';
  if (shift.kind === 'standby') return 'bg-info/10 text-highlighted border border-info/40';
  return 'bg-elevated text-muted';
}

function apply(row: RosterMemberRow, date: string, with_: Brush = brush.value) {
  if (props.readonly) return;
  draft.value = paint(draft.value, [{ relationshipId: row.relationshipId, date }], with_, memberDates.value);
}

function copyWeek(row: RosterMemberRow) {
  if (props.readonly) return;
  draft.value = copyPreviousWeek(draft.value, row.relationshipId, props.days, memberDates.value.get(row.relationshipId) ?? new Set());
}

function onPointerDown(event: PointerEvent, row: RosterMemberRow, date: string) {
  if (props.readonly || event.button !== 0) return;
  painting.value = true;
  apply(row, date);
}

function onPointerEnter(row: RosterMemberRow, date: string) {
  if (painting.value) apply(row, date);
}

/** A click from the keyboard (`Enter`, space) paints; a pointer already painted on press. */
function onClick(event: MouseEvent, row: RosterMemberRow, date: string) {
  if (event.detail === 0) apply(row, date);
}

const stop = () => {
  painting.value = false;
};

onMounted(() => window.addEventListener('pointerup', stop));
onBeforeUnmount(() => window.removeEventListener('pointerup', stop));

function focusCell(row: number, col: number) {
  focus.value = { row, col };
  root.value?.querySelector<HTMLButtonElement>(`[data-cell="${row}:${col}"]`)?.focus();
}

function onKeydown(event: KeyboardEvent, rowIndex: number, colIndex: number) {
  const moved = moveFocus({ row: rowIndex, col: colIndex }, event.key, { rows: props.rows.length, cols: props.days.length });
  if (moved) {
    event.preventDefault();
    focusCell(moved.row, moved.col);
    return;
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const picked = hotkeyBrush(event.key, props.templates);
  const row = props.rows[rowIndex];
  const date = props.days[colIndex];
  if (!picked || !row || !date) return;
  event.preventDefault();
  if (picked.kind !== 'clear') brush.value = picked;
  apply(row, date, picked);
}

const tabIndexOf = (row: number, col: number) => (focus.value.row === row && focus.value.col === col ? 0 : -1);
</script>

<template>
  <div
    ref="root"
    class="@container flex flex-col gap-4"
  >
    <div
      v-if="!readonly"
      class="flex flex-wrap items-center gap-2"
      role="toolbar"
      :aria-label="t(`${KEY}.grid.palette`)"
    >
      <UButton
        v-for="item in palette"
        :key="item.key"
        :icon="item.icon"
        :variant="sameBrush(item.brush, brush) ? 'solid' : 'outline'"
        :color="sameBrush(item.brush, brush) ? 'primary' : 'neutral'"
        :aria-pressed="sameBrush(item.brush, brush)"
        @click="brush = item.brush"
      >
        {{ item.label }}
        <UKbd
          v-if="item.hotkey"
          :value="item.hotkey"
          class="hidden @3xl:inline-flex"
        />
      </UButton>
    </div>
    <p
      v-if="!readonly"
      class="hidden text-sm text-muted @3xl:block"
    >
      {{ t(`${KEY}.grid.keyboard_help`) }}
    </p>

    <div class="hidden @3xl:block">
      <table
        class="w-full table-fixed border-separate border-spacing-1 select-none"
        :aria-label="t(`${KEY}.grid.caption`)"
      >
        <thead>
          <tr>
            <th
              scope="col"
              class="w-56 text-start text-sm font-medium text-muted"
            >
              {{ t(`${KEY}.grid.person`) }}
            </th>
            <th
              v-for="date in days"
              :key="date"
              scope="col"
              class="text-center text-sm font-medium text-muted"
            >
              {{ dayLabel(date) }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, rowIndex) in rows"
            :key="row.relationshipId"
          >
            <th
              scope="row"
              class="text-start align-middle"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="flex min-w-0 items-center gap-1">
                  <span class="truncate text-sm font-medium text-highlighted">{{ row.name ?? t(`${KEY}.grid.unnamed`) }}</span>
                  <UTooltip
                    v-if="rowFindings(row).length > 0"
                    :text="rowFindings(row).map(findingText).join(' · ')"
                  >
                    <UIcon
                      :name="SEVERITY_ICON[worstSeverity(rowFindings(row)) ?? 'info']"
                      :class="SEVERITY_TEXT[worstSeverity(rowFindings(row)) ?? 'info']"
                      class="size-4 shrink-0"
                      :aria-label="rowFindings(row).map(findingText).join(' · ')"
                    />
                  </UTooltip>
                </span>
                <ImansIconButton
                  v-if="!readonly"
                  icon="i-lucide-copy"
                  variant="ghost"
                  :label="t(`${KEY}.grid.copy_week`, { name: row.name ?? t(`${KEY}.grid.unnamed`) })"
                  @click="copyWeek(row)"
                />
              </div>
            </th>
            <td
              v-for="(date, colIndex) in days"
              :key="date"
              class="p-0"
            >
              <button
                type="button"
                :data-cell="`${rowIndex}:${colIndex}`"
                :tabindex="tabIndexOf(rowIndex, colIndex)"
                :aria-label="cellLabel(row, date)"
                :aria-disabled="readonly || !isMember(row, date)"
                class="relative flex min-h-11 w-full items-center justify-center rounded-md px-1 text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary"
                :class="cellClass(row, date)"
                @pointerdown="onPointerDown($event, row, date)"
                @pointerenter="onPointerEnter(row, date)"
                @click="onClick($event, row, date)"
                @focus="focus = { row: rowIndex, col: colIndex }"
                @keydown="onKeydown($event, rowIndex, colIndex)"
              >
                <span class="truncate">{{ isMember(row, date) ? (codeAt(row, date) ?? '·') : '—' }}</span>
                <UIcon
                  v-if="cellFindings(row, date).length > 0"
                  :name="SEVERITY_ICON[worstSeverity(cellFindings(row, date)) ?? 'info']"
                  :class="SEVERITY_TEXT[worstSeverity(cellFindings(row, date)) ?? 'info']"
                  class="absolute end-1 top-1 size-3.5"
                  aria-hidden="true"
                />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="flex flex-col gap-4 @3xl:hidden">
      <section
        v-for="date in days"
        :key="date"
        class="flex flex-col gap-2"
      >
        <h3 class="text-sm font-medium text-highlighted">
          {{ longDayLabel(date) }}
        </h3>
        <ul class="flex flex-col gap-2">
          <li
            v-for="row in rows"
            :key="row.relationshipId"
          >
            <button
              type="button"
              class="flex min-h-16 w-full items-center justify-between gap-2 rounded-md px-3 text-start"
              :class="cellClass(row, date)"
              :aria-label="cellLabel(row, date)"
              :aria-disabled="readonly || !isMember(row, date)"
              @click="apply(row, date)"
            >
              <span class="truncate font-medium">{{ row.name ?? t(`${KEY}.grid.unnamed`) }}</span>
              <span class="flex items-center gap-2 text-sm">
                <UIcon
                  v-if="cellFindings(row, date).length > 0"
                  :name="SEVERITY_ICON[worstSeverity(cellFindings(row, date)) ?? 'info']"
                  :class="SEVERITY_TEXT[worstSeverity(cellFindings(row, date)) ?? 'info']"
                  class="size-4"
                  aria-hidden="true"
                />
                {{ isMember(row, date) ? shiftName(shiftAt(row, date)) : t(`${KEY}.grid.not_member`) }}
              </span>
            </button>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
