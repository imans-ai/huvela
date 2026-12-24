<script setup lang="ts">
/**
 * A calendar's year as twelve month blocks of day cells (the cell conventions of the visual
 * kernel's `HeatGrid`: a state drawn with its icon and named in its label, so colour never carries
 * meaning alone, a 44 px target, one Tab stop and a visible focus). Each day shows what it is (working, weekly rest,
 * public holiday, the employer's day off) by an icon and a tint, and its facts with their
 * sources in a tooltip on hover and keyboard focus.
 *
 * - Keyboard: the arrows move a day or a week, Home and End to the ends of the week, Page Up and
 *   Page Down a month; Enter (or a click) emits `open` with the day, when `canOpen`. Nothing is
 *   written here: the page opens the day form.
 * - Phone (below `@3xl` of the container): one month at a time with previous and next, and the
 *   selected day's facts beneath it.
 * - Nothing moves or animates, so reduced motion has nothing to turn off.
 *
 * The HeatGrid component itself is not used: it turns into a list below `@3xl` of its own width,
 * which a month block always is.
 */
import { computed, nextTick, ref, watch } from 'vue';
import CalendarDayFacts from './CalendarDayFacts.vue';
import { type YearCell, type YearGrid, YEAR_DAY_LOOK, monthOf, moveDay } from './year-grid';

const props = defineProps<{
  grid: YearGrid;
  /** Whether a day opens the day form (the viewer may manage the calendar). */
  canOpen: boolean;
  /** The legal source of the weekly rest days. */
  restSource: string | null;
}>();
const emit = defineEmits<{ open: [date: string] }>();
/** The day that holds the Tab stop (and, on a phone, whose month is shown). */
const active = defineModel<string>('active', { required: true });

const { t, locale, localeProperties } = useI18n();
const tag = computed(() => localeProperties.value.language ?? locale.value);
const root = ref<HTMLElement | null>(null);

function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
const today = localToday();

const activeMonth = computed(() => monthOf(active.value));
const cells = computed(() => props.grid.months.flatMap(month => month.weeks.flatMap(week => week.cells)).filter((cell): cell is YearCell => cell !== null));
const activeCell = computed(() => cells.value.find(cell => cell.date === active.value) ?? null);

watch(() => props.grid.year, (year) => {
  if (active.value.startsWith(`${year}-`)) return;
  active.value = today.startsWith(`${year}-`) ? today : `${year}-01-01`;
}, { immediate: true });

const monthName = (month: number) => new Intl.DateTimeFormat(tag.value, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(props.grid.year, month - 1, 1)));
// 1 January 2024 was a Monday: ISO weekday n is 2024-01-n.
const weekdayShort = (weekday: number) => new Intl.DateTimeFormat(tag.value, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, weekday)));

function nameOf(cell: YearCell): string {
  return cell.holidays.map(holiday => ('key' in holiday.name ? t(holiday.name.key) : holiday.name.text)).join(', ');
}

function labelOf(cell: YearCell): string {
  const date = new Intl.DateTimeFormat(tag.value, { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(`${cell.date}T00:00:00Z`));
  const parts = [date, t(`huvela.calendar.grid.kinds.${cell.kind}`)];
  if (cell.holidays.length > 0) parts.push(nameOf(cell));
  if (cell.date === today) parts.push(t('huvela.calendar.grid.today'));
  return parts.join(', ');
}

async function focusDay(date: string) {
  active.value = date;
  await nextTick();
  root.value?.querySelector<HTMLElement>(`[data-date="${date}"]`)?.focus();
}

async function onKey(event: KeyboardEvent, date: string) {
  const next = moveDay(date, event.key, { year: props.grid.year, firstWeekday: props.grid.firstWeekday });
  if (next === null) return;
  event.preventDefault();
  await focusDay(next);
}

function onClick(date: string) {
  active.value = date;
  if (props.canOpen) emit('open', date);
}

function step(key: 'PageUp' | 'PageDown') {
  const next = moveDay(active.value, key, { year: props.grid.year, firstWeekday: props.grid.firstWeekday });
  if (next !== null) active.value = next;
}
</script>

<template>
  <div
    ref="root"
    class="flex flex-col gap-4"
  >
    <p class="hidden text-sm text-muted @3xl:block">
      <UKbd value="←" /> <UKbd value="→" /> <UKbd value="↑" /> <UKbd value="↓" />
      {{ t('huvela.calendar.grid.keys_days') }}
      <UKbd value="PageUp" /> <UKbd value="PageDown" />
      {{ t('huvela.calendar.grid.keys_months') }}
      <template v-if="canOpen">
        <UKbd value="Enter" />
        {{ t('huvela.calendar.grid.keys_open') }}
      </template>
    </p>

    <div class="flex items-center justify-between gap-2 @3xl:hidden">
      <ImansIconButton
        icon="i-lucide-chevron-left"
        :label="t('huvela.calendar.grid.previous_month')"
        :disabled="activeMonth === 1"
        @click="step('PageUp')"
      />
      <span class="font-medium text-highlighted capitalize">
        {{ monthName(activeMonth) }} {{ grid.year }}
      </span>
      <ImansIconButton
        icon="i-lucide-chevron-right"
        :label="t('huvela.calendar.grid.next_month')"
        :disabled="activeMonth === 12"
        @click="step('PageDown')"
      />
    </div>

    <div class="grid grid-cols-1 gap-6 @3xl:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-4">
      <section
        v-for="month in grid.months"
        :key="month.key"
        :class="month.month === activeMonth ? '' : 'hidden @3xl:block'"
      >
        <h3 class="mb-2 hidden font-medium text-highlighted capitalize @3xl:block">
          {{ monthName(month.month) }}
        </h3>
        <table
          role="grid"
          class="w-full table-fixed border-separate border-spacing-1 text-sm tabular-nums"
          :aria-label="`${monthName(month.month)} ${grid.year}`"
        >
          <thead>
            <tr>
              <th
                v-for="weekday in grid.weekdays"
                :key="weekday"
                scope="col"
                class="pb-1 text-center text-xs font-medium text-muted"
              >
                <abbr
                  :title="t(`huvela.calendar.weekdays.${weekday}`)"
                  class="no-underline"
                >{{ weekdayShort(weekday) }}</abbr>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="week in month.weeks"
              :key="week.key"
            >
              <td
                v-for="(cell, index) in week.cells"
                :key="cell?.date ?? `${week.key}:${index}`"
                class="p-0"
              >
                <UTooltip
                  v-if="cell"
                  :delay-duration="300"
                >
                  <button
                    type="button"
                    :data-date="cell.date"
                    :tabindex="cell.date === active ? 0 : -1"
                    :aria-label="labelOf(cell)"
                    :aria-current="cell.date === today ? 'date' : undefined"
                    class="flex h-11 w-full flex-col items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                    :class="[YEAR_DAY_LOOK[cell.kind].tint, cell.date === today ? 'ring-1 ring-primary' : '', canOpen ? 'cursor-pointer hover:bg-accented' : 'cursor-default']"
                    @keydown="onKey($event, cell.date)"
                    @focus="active = cell.date"
                    @click="onClick(cell.date)"
                  >
                    <span :class="cell.date === today ? 'font-semibold' : ''">{{ cell.day }}</span>
                    <UIcon
                      v-if="YEAR_DAY_LOOK[cell.kind].icon"
                      :name="YEAR_DAY_LOOK[cell.kind].icon ?? ''"
                      class="size-3"
                      aria-hidden="true"
                    />
                  </button>
                  <template #content>
                    <div class="max-w-xs">
                      <CalendarDayFacts
                        :date="cell.date"
                        :kind="cell.kind"
                        :holidays="cell.holidays"
                        :rest-source="restSource"
                      />
                    </div>
                  </template>
                </UTooltip>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>

    <div
      v-if="activeCell"
      class="rounded-md border border-default p-3 @3xl:hidden"
      aria-live="polite"
    >
      <CalendarDayFacts
        :date="activeCell.date"
        :kind="activeCell.kind"
        :holidays="activeCell.holidays"
        :rest-source="restSource"
      />
      <UButton
        v-if="canOpen"
        class="mt-3"
        :label="t('huvela.calendar.grid.open_day')"
        icon="i-lucide-calendar-plus"
        color="neutral"
        variant="outline"
        @click="emit('open', activeCell.date)"
      />
    </div>
  </div>
</template>
