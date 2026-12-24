<script setup lang="ts">
/**
 * What one day of a calendar is, in words: its kind (with the weekly rest's legal source on a rest
 * day) and each holiday or day off on it with where it comes from (the Country Pack citing the
 * law, or the Organization) and what is not confirmed. Shown in a day's tooltip in the year grid,
 * under the month on a phone and at the top of the day form.
 */
import { useTimeFormat } from '../time';
import type { Holiday } from './types';
import type { YearDayKind } from './year-grid';

defineProps<{
  date: string;
  kind: YearDayKind;
  holidays: readonly Holiday[];
  /** The legal source of the weekly rest days. */
  restSource: string | null;
}>();

const { t } = useI18n();
const format = useTimeFormat();

const nameOf = (holiday: Holiday) => ('key' in holiday.name ? t(holiday.name.key) : holiday.name.text);
</script>

<template>
  <div class="flex flex-col gap-2 text-sm">
    <p class="font-medium text-highlighted">
      {{ format.date(date, { dateStyle: 'full' }) }}
    </p>
    <p class="text-muted">
      {{ t(`huvela.calendar.grid.kinds.${kind}`) }}<template v-if="kind === 'rest' && restSource">
        · {{ t('huvela.calendar.grid.rest_source', { source: restSource }) }}
      </template>
    </p>
    <ul
      v-if="holidays.length > 0"
      class="flex flex-col gap-2"
    >
      <li
        v-for="(holiday, index) in holidays"
        :key="`${holiday.origin}:${index}`"
        class="flex flex-col"
      >
        <span class="text-highlighted">{{ nameOf(holiday) }}</span>
        <span class="text-muted">
          {{ t(`huvela.calendar.scopes.${holiday.scope}`) }} · {{ t(`huvela.calendar.origins.${holiday.origin}`) }}<template v-if="holiday.source">
            · {{ holiday.source }}
          </template>
        </span>
        <span
          v-if="holiday.unconfirmed"
          class="text-muted"
        >
          {{ t('huvela.calendar.page.unconfirmed', { note: holiday.unconfirmed }) }}
        </span>
      </li>
    </ul>
  </div>
</template>
