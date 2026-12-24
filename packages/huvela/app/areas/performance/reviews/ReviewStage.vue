<script setup lang="ts">
/**
 * Where a review is: answering, Conclusion, ready to release, released, as an ordered list whose
 * current step is named in words and marked with an icon (never by colour alone), with the date
 * each step is due. Vertical on a phone, a row from `@3xl`.
 *
 * @example
 * <ReviewStage :state="review.state" :cycle="review.cycle" />
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import type { ReviewState, ReviewView } from './types';

const props = defineProps<{
  state: ReviewState;
  cycle: Pick<ReviewView['cycle'], 'answeringDue' | 'conclusionDue' | 'releaseFrom' | 'releaseUntil'>;
}>();

const { t } = useI18n();
const format = useTimeFormat();

const STEPS = ['collecting', 'concluding', 'ready', 'released'] as const;

const position = computed(() => {
  if (props.state === 'pending' || props.state === 'nominating') return 0;
  if (props.state === 'calibrating') return 2;
  const index = STEPS.indexOf(props.state as (typeof STEPS)[number]);
  return index === -1 ? -1 : index;
});

const steps = computed(() => STEPS.map((step, index) => ({
  step,
  status: position.value === -1 ? 'stopped' : index < position.value || props.state === 'released' ? 'done' : index === position.value ? 'current' : 'upcoming',
  date: step === 'collecting' ? props.cycle.answeringDue : step === 'concluding' ? props.cycle.conclusionDue : step === 'ready' ? props.cycle.releaseUntil : null,
})));

const ICONS = { done: 'i-lucide-circle-check', current: 'i-lucide-circle-dot', upcoming: 'i-lucide-circle', stopped: 'i-lucide-circle-slash' } as const;
</script>

<template>
  <div class="flex flex-col gap-2">
    <p
      v-if="position === -1"
      class="text-sm text-muted"
    >
      {{ t(`huvela.performance.review_states.${state}`) }}
    </p>
    <ol class="flex flex-col gap-3 @3xl:flex-row @3xl:gap-6">
      <li
        v-for="entry in steps"
        :key="entry.step"
        class="flex items-start gap-2"
        :aria-current="entry.status === 'current' ? 'step' : undefined"
      >
        <UIcon
          :name="ICONS[entry.status as keyof typeof ICONS]"
          :class="entry.status === 'current' ? 'mt-0.5 size-5 shrink-0 text-primary' : 'mt-0.5 size-5 shrink-0 text-dimmed'"
          aria-hidden="true"
        />
        <span class="flex flex-col">
          <span :class="entry.status === 'current' ? 'text-sm font-medium text-highlighted' : 'text-sm text-muted'">
            {{ t(`huvela.performance.stage.${entry.step}`) }}
            <span class="sr-only">({{ t(`huvela.performance.stage.status.${entry.status}`) }})</span>
          </span>
          <span
            v-if="entry.date && entry.status !== 'done'"
            class="text-xs text-muted"
          >
            {{ t('huvela.performance.stage.until', { date: format.date(entry.date) }) }}
          </span>
        </span>
      </li>
    </ol>
  </div>
</template>
