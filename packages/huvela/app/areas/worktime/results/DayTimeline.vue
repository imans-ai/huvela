<script setup lang="ts">
/**
 * One Operational Day, as the three lenses show it (module map: `DayTimeline`): the day's bar
 * (`DayBar`), then its twin as lists: every mark with its source (original, included, pre-assigned,
 * predefined) and whether it lacks its pair, the slices with their Time Quantity, the day's
 * quantities and the findings with what resolves each. A manager or a time specialist
 * (`acknowledgeAs`) acknowledges a finding here; for a day without marks the action says "no
 * absence". A forgotten exit is never closed by itself, and a day still within its acquisition
 * grace, or recomputed for this read, says so.
 */
import { computed } from 'vue';
import { hoursOf, wallTimeOf } from '../arrangements/types';
import AcknowledgeButton from './AcknowledgeButton.vue';
import DayBar from './DayBar.vue';
import { NO_ABSENCE_FINDING, SHOWN_QUANTITIES, type TimelineDayView, openFindings, severityColor, severityIcon } from './types';

const props = withDefaults(defineProps<{
  day: TimelineDayView;
  /** Who may acknowledge here: the manager (`team`), a time specialist (`time`), or nobody. */
  acknowledgeAs?: 'team' | 'time' | null;
}>(), { acknowledgeAs: null });
const emit = defineEmits<{ changed: [] }>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.results';
const time = (instant: string) => wallTimeOf(instant, props.day.zone, locale.value);
const orphan = (id: string) => props.day.orphans.includes(id);
const seconds = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 1000);

const marks = computed(() => [...props.day.marks, ...props.day.derivedMarks]
  .filter((mark, index, list) => list.findIndex(other => other.id === mark.id) === index)
  .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
const quantities = computed(() => SHOWN_QUANTITIES.flatMap((key) => {
  const value = props.day.quantities[key] ?? 0;
  return value > 0 ? [{ key, value }] : [];
}));
const findings = computed(() => openFindings(props.day.findings));
const acknowledged = computed(() => props.day.findings.filter(item => item.acknowledged));
const expectedText = computed(() => {
  const expected = props.day.expected;
  if (!expected) return null;
  if (expected.state === 'unknown') return t(`huvela.worktime.arrangements.unknown_reasons.${expected.reason ?? 'no_arrangement'}`);
  if (expected.kind !== 'work') return t(`huvela.worktime.arrangements.expected_kinds.${expected.kind}`);
  const work = expected.segments.filter(segment => segment.kind === 'work');
  const first = work[0];
  const last = work.at(-1);
  const span = first && last ? `${time(first.from)}–${time(last.to)}` : t(`${KEY}.day.flexible`);
  return `${span} · ${hoursOf(expected.remainingSeconds)}`;
});
const sliceLabel = (slice: TimelineDayView['slices'][number]) => (slice.kind === 'worked' || slice.kind === 'declared'
  ? t(`${KEY}.quantities.${slice.tags.band ?? 'regular'}`)
  : t(`${KEY}.slice_kinds.${slice.kind}`));
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap gap-2">
      <UBadge
        v-if="day.completeness === 'provisional'"
        color="neutral"
        variant="subtle"
        icon="i-lucide-hourglass"
        :label="t(`${KEY}.day.provisional`)"
      />
      <UBadge
        v-if="day.fresh === 'computed'"
        color="neutral"
        variant="subtle"
        icon="i-lucide-refresh-cw"
        :label="t(`${KEY}.day.computed`)"
      />
      <UBadge
        v-if="day.state !== 'complete'"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :label="t(`${KEY}.states.${day.state}`)"
      />
    </div>
    <p
      v-if="expectedText"
      class="text-muted"
    >
      {{ t(`${KEY}.day.expected`, { expected: expectedText }) }}
    </p>

    <DayBar :day="day" />

    <section class="flex flex-col gap-2">
      <h3 class="text-sm font-medium text-highlighted">
        {{ t(`${KEY}.day.marks`) }}
      </h3>
      <p
        v-if="marks.length === 0"
        class="text-muted"
      >
        {{ t(`${KEY}.day.no_marks`) }}
      </p>
      <ul
        v-else
        role="list"
        class="flex flex-col"
      >
        <li
          v-for="mark in marks"
          :key="mark.id"
          class="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-default py-2 last:border-b-0"
        >
          <span class="font-medium text-highlighted tabular-nums">{{ time(mark.at) }}</span>
          <span class="flex flex-wrap gap-2">
            <UBadge
              color="neutral"
              variant="outline"
              :label="t(`${KEY}.sources.${mark.source}`)"
            />
            <UBadge
              v-if="orphan(mark.id)"
              color="error"
              variant="subtle"
              icon="i-lucide-flag"
              :label="t(`${KEY}.day.unpaired`)"
            />
          </span>
        </li>
      </ul>
    </section>

    <section
      v-if="day.slices.length > 0"
      class="flex flex-col gap-2"
    >
      <h3 class="text-sm font-medium text-highlighted">
        {{ t(`${KEY}.day.slices`) }}
      </h3>
      <ul
        role="list"
        class="flex flex-col"
      >
        <li
          v-for="slice in day.slices"
          :key="`${slice.from}:${slice.kind}`"
          class="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-default py-2 last:border-b-0"
        >
          <span class="tabular-nums text-highlighted">{{ time(slice.from) }}–{{ time(slice.to) }}</span>
          <span class="flex flex-wrap gap-2 text-sm text-muted">
            <span>{{ sliceLabel(slice) }}</span>
            <span v-if="slice.tags.night">{{ slice.tags.extension ? t(`${KEY}.day.night_extension`) : t(`${KEY}.day.night`) }}</span>
            <span class="tabular-nums">{{ hoursOf(seconds(slice.from, slice.to)) }}</span>
          </span>
        </li>
      </ul>
    </section>

    <section
      v-if="quantities.length > 0"
      class="flex flex-col gap-2"
    >
      <h3 class="text-sm font-medium text-highlighted">
        {{ t(`${KEY}.day.quantities`) }}
      </h3>
      <dl class="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
        <div
          v-for="item in quantities"
          :key="item.key"
          class="flex flex-col"
        >
          <dt class="text-sm text-muted">
            {{ t(`${KEY}.quantities.${item.key}`) }}
          </dt>
          <dd class="tabular-nums text-highlighted">
            {{ hoursOf(item.value) }}
          </dd>
        </div>
      </dl>
    </section>

    <section
      v-if="findings.length > 0"
      class="flex flex-col gap-2"
    >
      <h3 class="text-sm font-medium text-highlighted">
        {{ t(`${KEY}.day.findings`) }}
      </h3>
      <UAlert
        v-for="finding in findings"
        :key="`${finding.kind}:${finding.anchor}`"
        :color="severityColor(finding.severity)"
        :icon="severityIcon(finding.severity)"
        variant="subtle"
        :title="`${t(`${KEY}.severities.${finding.severity}`)} · ${t(`${KEY}.findings.${finding.kind}.title`)}`"
        :description="t(`${KEY}.findings.${finding.kind}.resolve`)"
      >
        <template
          v-if="props.acknowledgeAs && finding.acknowledgeable"
          #actions
        >
          <AcknowledgeButton
            :as="props.acknowledgeAs"
            :relationship-id="day.relationshipId"
            :date="day.date"
            :finding="finding"
            @done="emit('changed')"
          />
        </template>
      </UAlert>
    </section>

    <section
      v-if="acknowledged.length > 0"
      class="flex flex-col gap-2"
    >
      <h3 class="text-sm font-medium text-highlighted">
        {{ t(`${KEY}.day.acknowledged`) }}
      </h3>
      <ul
        role="list"
        class="flex flex-col gap-1 text-sm text-muted"
      >
        <li
          v-for="finding in acknowledged"
          :key="`${finding.kind}:${finding.anchor}`"
        >
          {{ finding.kind === NO_ABSENCE_FINDING ? t(`${KEY}.attention.no_absence_recorded`) : t(`${KEY}.findings.${finding.kind}.title`) }}
        </li>
      </ul>
    </section>
  </div>
</template>
