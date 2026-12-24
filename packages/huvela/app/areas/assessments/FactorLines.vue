<script setup lang="ts">
/**
 * A result's factors (the UX note): each a dot on a plain line from 1 to 5 between two poles worded
 * as equally valued, and the one sentence of the third it falls in, which is the line's text twin.
 * One factor per row, full width. No types, codes, quadrants, percentiles or colours that say good
 * or bad: every dot has the same neutral colour.
 */
import { type FactorLine, dotPercent, localized } from './model';

const props = defineProps<{ factors: readonly FactorLine[]; fallbackLocale?: string | null }>();

const { t, locale } = useI18n();
const text = (value: FactorLine['name']) => localized(value, locale.value, props.fallbackLocale);
</script>

<template>
  <ol class="flex flex-col gap-6">
    <li
      v-for="factor in props.factors"
      :key="factor.code"
      class="flex flex-col gap-2"
    >
      <h3 class="font-heading text-base font-medium text-highlighted">
        {{ text(factor.name) }}
      </h3>
      <div
        class="flex flex-col gap-1"
        role="img"
        :aria-label="t('huvela.assessments.result.line_label', { factor: text(factor.name), score: factor.score, low: text(factor.lowPole), high: text(factor.highPole) })"
      >
        <div class="relative h-6">
          <div class="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-accented" />
          <div
            class="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-default bg-inverted"
            :style="{ left: dotPercent(factor.position) }"
          />
        </div>
        <div class="flex justify-between gap-4 text-xs text-muted">
          <span>{{ text(factor.lowPole) }}</span>
          <span class="text-right">{{ text(factor.highPole) }}</span>
        </div>
      </div>
      <p class="text-sm">
        {{ text(factor.sentence) }}
      </p>
    </li>
  </ol>
</template>
