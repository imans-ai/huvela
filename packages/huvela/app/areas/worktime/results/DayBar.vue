<script setup lang="ts">
/**
 * One Operational Day as a bar over its 24 hours (widened to a night shift's morning): a ghost lane
 * for the Expected Day with its absences, and a lane of the day's slices (worked, overtime, break,
 * standby; night time striped), with a tick at every mark and a flag on a mark without its pair.
 * Hovering or focusing a part shows its time and Time Quantity; every part is in the tab order. The
 * list of marks, slices and quantities under it (`DayTimeline`) is its twin. Positions are derived
 * on render (`dayBar`); nothing moves under `prefers-reduced-motion` because nothing animates.
 *
 * The visual primitives offer a lane timeline at the scale of days only, so this bar is drawn here;
 * it moves to the primitive when an intraday scale exists.
 */
import { computed } from 'vue';
import { hoursOf, wallTimeOf } from '../arrangements/types';
import { type BarPart, type BarTone, type TimelineDayView, dayBar, hourTicks } from './types';

const props = defineProps<{ day: TimelineDayView }>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.results';
const bar = computed(() => dayBar(props.day));
const axis = computed(() => hourTicks(props.day.window, props.day.zone));
const time = (instant: string) => wallTimeOf(instant, props.day.zone, locale.value);
const expectedParts = computed(() => bar.value.parts.filter(part => part.lane === 'expected'));
const actualParts = computed(() => bar.value.parts.filter(part => part.lane === 'actual'));
const orphanTicks = computed(() => bar.value.ticks.filter(tick => tick.orphan));

const TONES: Readonly<Record<BarTone, string>> = {
  worked: 'bg-primary/70',
  overtime: 'bg-warning/70',
  break: 'bg-elevated border border-accented',
  standby: 'bg-info/40',
  expected: 'border border-dashed border-accented',
  excused: 'bg-success/20 border border-success/60',
};
const NIGHT = '[background-image:repeating-linear-gradient(135deg,transparent_0_6px,var(--ui-border-accented)_6px_8px)]';

const legend = computed(() => [
  { label: t(`${KEY}.quantities.regular`), swatch: TONES.worked },
  { label: t(`${KEY}.bar.overtime`), swatch: TONES.overtime },
  { label: t(`${KEY}.slice_kinds.break`), swatch: TONES.break },
  { label: t(`${KEY}.day.night`), swatch: `${TONES.worked} ${NIGHT}` },
  { label: t(`${KEY}.bar.expected`), swatch: TONES.expected },
  { label: t(`${KEY}.bar.excused`), swatch: TONES.excused },
]);

function describe(part: BarPart): string {
  const what = part.tone === 'expected'
    ? t(`${KEY}.bar.expected`)
    : part.tone === 'excused'
      ? t(`${KEY}.bar.excused`)
      : part.tone === 'break' || part.tone === 'standby'
        ? t(`${KEY}.slice_kinds.${part.label}`)
        : t(`${KEY}.quantities.${part.label}`);
  const night = part.night ? ` · ${t(`${KEY}.day.night`)}` : '';
  return `${what}${night}: ${time(part.from)}–${time(part.to)} (${hoursOf(part.seconds)})`;
}
</script>

<template>
  <figure
    class="flex flex-col gap-2"
    :aria-label="t(`${KEY}.bar.title`)"
  >
    <div class="relative h-4 text-xs text-muted">
      <span
        v-for="tick in axis"
        :key="tick.left"
        class="absolute -translate-x-1/2 tabular-nums"
        :style="{ left: `${tick.left}%` }"
      >
        {{ tick.label }}
      </span>
    </div>
    <div class="relative h-4 rounded-sm bg-default">
      <UTooltip
        v-for="part in expectedParts"
        :key="part.id"
        :text="describe(part)"
      >
        <span
          tabindex="0"
          class="absolute inset-y-0 rounded-sm focus-visible:outline-2 focus-visible:outline-primary"
          :class="TONES[part.tone]"
          :style="{ left: `${part.left}%`, width: `${part.width}%` }"
          :aria-label="describe(part)"
        />
      </UTooltip>
    </div>
    <div class="relative h-8 rounded-sm bg-muted">
      <UTooltip
        v-for="part in actualParts"
        :key="part.id"
        :text="describe(part)"
      >
        <span
          tabindex="0"
          class="absolute inset-y-0 rounded-sm focus-visible:outline-2 focus-visible:outline-primary"
          :class="[TONES[part.tone], part.night ? NIGHT : '']"
          :style="{ left: `${part.left}%`, width: `${part.width}%` }"
          :aria-label="describe(part)"
        />
      </UTooltip>
      <span
        v-for="tick in bar.ticks"
        :key="tick.id"
        class="pointer-events-none absolute -inset-y-1 w-0.5 -translate-x-1/2"
        :class="tick.orphan ? 'bg-error' : 'bg-inverted'"
        :style="{ left: `${tick.left}%` }"
      />
      <UIcon
        v-for="tick in orphanTicks"
        :key="`${tick.id}:flag`"
        name="i-lucide-flag"
        class="pointer-events-none absolute -top-5 size-4 -translate-x-1/2 text-error"
        :style="{ left: `${tick.left}%` }"
      />
    </div>
    <figcaption class="flex flex-wrap gap-4 text-xs text-muted">
      <span
        v-for="item in legend"
        :key="item.label"
        class="flex items-center gap-1"
      >
        <span
          class="inline-block size-3 rounded-sm"
          :class="item.swatch"
        />
        {{ item.label }}
      </span>
      <span class="flex items-center gap-1">
        <UIcon
          name="i-lucide-flag"
          class="size-3 text-error"
        />
        {{ t(`${KEY}.day.unpaired`) }}
      </span>
    </figcaption>
  </figure>
</template>
