<script setup lang="ts">
/**
 * `worktime`'s section of the punch page (`/huvela/me/time`, a `timeclock` frame): today's
 * expectation for the relationship shown, how many of the worker's days need attention, and links to
 * today's day and the provisional statement. Props of a punch-page section: `relationshipId`,
 * `localDate`.
 */
import { computed } from 'vue';
import { hoursOf, wallTimeOf } from '../arrangements/types';
import { useDay, useMyAttention } from './queries';

const props = defineProps<{ relationshipId: string | null; localDate: string }>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.results';
const day = useDay('me', () => props.localDate, () => props.relationshipId);
const attention = useMyAttention();
const count = computed(() => (attention.data ?? []).filter(row => row.relationshipId === props.relationshipId).length);
const expected = computed(() => {
  const value = day.data?.expected;
  if (!value) return null;
  if (value.state === 'unknown') return t(`huvela.worktime.arrangements.unknown_reasons.${value.reason ?? 'no_arrangement'}`);
  if (value.kind !== 'work') return t(`huvela.worktime.arrangements.expected_kinds.${value.kind}`);
  const work = value.segments.filter(segment => segment.kind === 'work');
  const first = work[0];
  const last = work.at(-1);
  const span = first && last ? `${wallTimeOf(first.from, value.zone, locale.value)}–${wallTimeOf(last.to, value.zone, locale.value)}` : t(`${KEY}.day.flexible`);
  return `${span} · ${hoursOf(value.remainingSeconds)}`;
});
const dayLink = computed(() => (props.relationshipId ? `/huvela/me/time/days/${props.localDate}?relationshipId=${props.relationshipId}` : `/huvela/me/time/days/${props.localDate}`));
</script>

<template>
  <UCard>
    <div class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t(`${KEY}.today.title`)"
        :level="2"
      />
      <p
        v-if="expected"
        class="text-highlighted"
      >
        {{ t(`${KEY}.day.expected`, { expected }) }}
      </p>
      <UButton
        v-if="count > 0"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        class="min-h-16"
        :label="t(`${KEY}.today.attention`, { count }, count)"
        to="/huvela/me/time/statement"
      />
      <div class="grid grid-cols-1 gap-2 @3xl:grid-cols-2">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-calendar-clock"
          class="min-h-16 justify-center"
          :label="t(`${KEY}.today.open_day`)"
          :to="dayLink"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-file-clock"
          class="min-h-16 justify-center"
          :label="t(`${KEY}.today.open_statement`)"
          to="/huvela/me/time/statement"
        />
      </div>
    </div>
  </UCard>
</template>
