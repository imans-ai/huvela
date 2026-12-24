<script setup lang="ts" generic="R extends { from: string; to: string | null; kind: 'change' | 'correction'; reason: string | null; scheduled: boolean }">
/**
 * The versions of a unit or a Job, newest first: the interval each holds over, whether it is the
 * one in force on the date read, scheduled for later, or a Correction, its reason, and (in the
 * `version` slot) what it holds. Shared by the unit and Job details.
 */
import { computed } from 'vue';

const props = defineProps<{
  rows: readonly R[];
  /** The date the page reads. */
  on: string;
}>();

defineSlots<{
  version(props: { row: R; previous: R | null }): unknown;
}>();

const { t, locale } = useI18n();
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));
const lastDay = (to: string) => {
  const date = new Date(`${to}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return dateFormat.value.format(date);
};

const ordered = computed(() => props.rows
  .map((row, index) => ({ row, previous: index > 0 ? props.rows[index - 1]! : null }))
  .reverse());

const inForce = (row: R) => row.from <= props.on && (row.to === null || props.on < row.to);
const interval = (row: R) => (row.to === null
  ? t('huvela.org.structure.versions.from', { date: formatDate(row.from) })
  : t('huvela.org.structure.versions.between', { from: formatDate(row.from), to: lastDay(row.to) }));
</script>

<template>
  <ol class="flex flex-col gap-3">
    <li
      v-for="{ row, previous } in ordered"
      :key="`${row.from}-${row.kind}`"
      class="rounded-md border border-default p-3"
      :class="inForce(row) ? 'bg-elevated' : ''"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-sm font-medium text-highlighted">
          {{ interval(row) }}
        </span>
        <UBadge
          v-if="inForce(row)"
          :label="t('huvela.org.structure.versions.in_force')"
          color="success"
          variant="subtle"
        />
        <UBadge
          v-if="row.scheduled"
          :label="t('huvela.org.structure.versions.scheduled')"
          color="info"
          variant="subtle"
          icon="i-lucide-calendar-clock"
        />
        <UBadge
          v-if="row.kind === 'correction'"
          :label="t('huvela.org.structure.versions.correction')"
          color="warning"
          variant="subtle"
        />
      </div>
      <div class="mt-2 text-sm text-default">
        <slot
          name="version"
          :row="row"
          :previous="previous"
        />
      </div>
      <p
        v-if="row.reason"
        class="mt-2 text-sm text-muted"
      >
        {{ t('huvela.org.structure.versions.reason', { reason: row.reason }) }}
      </p>
    </li>
  </ol>
</template>
