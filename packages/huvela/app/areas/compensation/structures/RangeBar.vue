<script setup lang="ts">
/**
 * One Pay Range drawn as a bar: minimum, midpoint and maximum with their amounts, the Steps as
 * ticks, and optionally a marker (a person's Reference Pay, or the Step they hold). Usable on a
 * phone: the amounts sit under the bar, never beside it.
 *
 * @example
 * <RangeBar :range="range" currency="BRL" />
 */
import { computed } from 'vue';
import { type Range, barPosition, formatMoney } from './model';

const props = withDefaults(defineProps<{
  range: Pick<Range, 'min' | 'midpoint' | 'max' | 'steps'>;
  currency: string;
  /** An amount to mark on the bar, already in the range's basis. */
  marker?: string | null;
  /** The Step to highlight. */
  step?: string | null;
}>(), { marker: null, step: null });

const { t, locale } = useI18n();
const money = (amount: string) => formatMoney(amount, props.currency, locale.value);
const midpoint = computed(() => barPosition(props.range.midpoint, props.range.min, props.range.max));
const ticks = computed(() => props.range.steps.map(step => ({ ...step, at: barPosition(step.value, props.range.min, props.range.max) })));
const markerAt = computed(() => (props.marker === null ? null : barPosition(props.marker, props.range.min, props.range.max)));
const label = computed(() => t('huvela.compensation.structures.range.aria', { min: money(props.range.min), midpoint: money(props.range.midpoint), max: money(props.range.max) }));
</script>

<template>
  <div
    class="flex flex-col gap-1"
    role="img"
    :aria-label="label"
  >
    <div class="relative h-3 rounded-full bg-elevated">
      <div class="absolute inset-y-0 left-0 right-0 rounded-full bg-primary/30" />
      <span
        v-for="tick in ticks"
        :key="tick.code"
        class="absolute inset-y-0 w-px"
        :class="tick.code === step ? 'bg-primary' : 'bg-default'"
        :style="{ left: `${tick.at}%` }"
      />
      <span
        class="absolute -inset-y-0.5 w-0.5 bg-primary"
        :style="{ left: `${midpoint}%` }"
      />
      <span
        v-if="markerAt !== null"
        class="absolute -top-1 size-5 -translate-x-1/2 rounded-full border-2 border-default bg-inverted"
        :style="{ left: `${markerAt}%` }"
      />
    </div>
    <div class="flex justify-between gap-2 text-xs text-muted tabular-nums">
      <span>{{ money(range.min) }}</span>
      <span>{{ money(range.midpoint) }}</span>
      <span>{{ money(range.max) }}</span>
    </div>
  </div>
</template>
