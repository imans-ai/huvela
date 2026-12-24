<script setup lang="ts">
/**
 * Explains a deadline the calendar computed: what the rule asks, the anchor, where it landed, each
 * day passed over and why (a weekend rest day, a holiday with its source), the candidates of an
 * "earliest of" or "latest of" rule and the one chosen, the levels of public holidays that were
 * unknown, and the dataset versions used. An area's screen passes the `deadline` answer its route
 * returned.
 *
 * @example
 * <DeadlineExplanation :deadline="request.deadline" />
 */
import { computed } from 'vue';
import { useTimeFormat } from '../time';
import { type DayReason, type DeadlineStep, type DeadlineView, ruleCopy } from './types';

const props = withDefaults(defineProps<{
  deadline?: DeadlineView;
  /** A nested candidate, rendered without the summary. */
  step?: DeadlineStep;
}>(), {
  deadline: undefined,
  step: undefined,
});

const { t } = useI18n();
const format = useTimeFormat();
const shown = computed(() => props.step ?? props.deadline?.explanation);

function ruleText(current: DeadlineStep): string {
  const copy = ruleCopy(current.rule);
  const params = { ...copy.params } as Record<string, string | number>;
  if (typeof params.dayKind === 'string') params.dayKind = t(`huvela.calendar.day_kinds.${params.dayKind}`);
  return t(copy.key, params);
}

function reasonText(reason: DayReason): string {
  if (reason.kind === 'rest_day') return t('huvela.calendar.explanation.rest_day', { weekday: t(`huvela.calendar.weekdays.${reason.dayOfWeek}`) });
  const { holiday } = reason;
  const name = 'key' in holiday.name ? t(holiday.name.key) : holiday.name.text;
  return holiday.source
    ? t('huvela.calendar.explanation.holiday_with_source', { name, source: holiday.source })
    : t('huvela.calendar.explanation.holiday', { name });
}
</script>

<template>
  <div
    v-if="shown"
    class="flex flex-col gap-3"
  >
    <p class="text-highlighted">
      {{ ruleText(shown) }}
    </p>
    <dl class="grid grid-cols-1 gap-2 @md:grid-cols-3">
      <div>
        <dt class="text-sm text-muted">
          {{ t('huvela.calendar.explanation.anchor') }}
        </dt>
        <dd>{{ format.date(shown.anchor) }}</dd>
      </div>
      <div>
        <dt class="text-sm text-muted">
          {{ t('huvela.calendar.explanation.start') }}
        </dt>
        <dd>{{ format.date(shown.start) }}</dd>
      </div>
      <div>
        <dt class="text-sm text-muted">
          {{ t('huvela.calendar.explanation.date') }}
        </dt>
        <dd class="font-medium text-highlighted">
          {{ format.date(shown.date) }}
        </dd>
      </div>
    </dl>
    <ul
      v-if="shown.skipped.length > 0"
      class="flex flex-col gap-1"
      :aria-label="t('huvela.calendar.explanation.skipped')"
    >
      <li
        v-for="day in shown.skipped"
        :key="day.date"
        class="text-sm"
      >
        <span class="text-highlighted">{{ format.date(day.date) }}</span>
        <span class="text-muted"> · {{ day.reasons.map(reasonText).join('; ') }}</span>
      </li>
    </ul>
    <ol
      v-if="shown.candidates.length > 0"
      class="flex flex-col gap-3 border-l border-default pl-4"
    >
      <li
        v-for="(candidate, index) in shown.candidates"
        :key="index"
      >
        <UBadge
          v-if="index === shown.chosen"
          :label="t('huvela.calendar.explanation.chosen')"
          color="primary"
          variant="subtle"
        />
        <DeadlineExplanation :step="candidate" />
      </li>
    </ol>
    <template v-if="deadline && !step">
      <UAlert
        v-for="warning in deadline.warnings"
        :key="`${warning.year}-${warning.level}`"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="t(`huvela.calendar.explanation.unknown.${warning.level}`, { year: warning.year })"
      />
      <p class="text-sm text-muted">
        {{ t('huvela.calendar.explanation.versions', { versions: deadline.versions.map(pin => `${pin.key} ${pin.version} (${pin.pack} ${pin.release})`).join(', ') }) }}
      </p>
    </template>
  </div>
</template>
