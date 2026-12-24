<script setup lang="ts">
/**
 * The provisional Time Statement of a calendar month: the month's totals with the weekly
 * quantities, then per day the marks, the worked and expected time and what needs attention. Always
 * labelled provisional: the statement issued at closing is a Document version of the `closing`
 * group, and seeing it is not agreeing with it. Coordinates, photos and medical details never
 * appear. One column of rows at every width.
 */
import { computed } from 'vue';
import { hoursOf, wallTimeOf } from '../arrangements/types';
import { PERIOD_QUANTITIES, SHOWN_QUANTITIES, type DayView, type StatementView, openFindings } from './types';

const props = defineProps<{ statement: StatementView; dayLink?: ((date: string) => string) | null }>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.results';
const dateLabel = (date: string) => new Intl.DateTimeFormat(locale.value, { weekday: 'short', day: '2-digit', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
const totals = computed(() => [...SHOWN_QUANTITIES, ...PERIOD_QUANTITIES].flatMap((key) => {
  const value = props.statement.totals[key] ?? 0;
  return value > 0 ? [{ key, value }] : [];
}));
const value = (key: string, amount: number) => (key === 'weekly_rest_lost_days' ? t(`${KEY}.statement.days_count`, { count: amount }, amount) : hoursOf(amount));
const marksOf = (day: DayView) => [...day.marks].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map(mark => wallTimeOf(mark.at, day.zone, locale.value)).join(' · ');
const attentionOf = (day: DayView) => openFindings(day.findings).map(item => t(`${KEY}.findings.${item.kind}.title`)).join(' · ');
</script>

<template>
  <div class="flex flex-col gap-6">
    <UAlert
      color="neutral"
      variant="subtle"
      icon="i-lucide-info"
      :title="t(`${KEY}.statement.provisional_title`)"
      :description="t(`${KEY}.statement.provisional_description`)"
    />
    <section class="flex flex-col gap-2">
      <h2 class="text-base font-semibold text-highlighted">
        {{ t(`${KEY}.statement.totals`) }}
      </h2>
      <dl class="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
        <div
          v-for="item in totals"
          :key="item.key"
          class="flex flex-col"
        >
          <dt class="text-sm text-muted">
            {{ t(`${KEY}.quantities.${item.key}`) }}
          </dt>
          <dd class="tabular-nums text-highlighted">
            {{ value(item.key, item.value) }}
          </dd>
        </div>
      </dl>
    </section>
    <section class="flex flex-col gap-2">
      <h2 class="text-base font-semibold text-highlighted">
        {{ t(`${KEY}.statement.days`) }}
      </h2>
      <ul
        role="list"
        class="flex flex-col"
      >
        <li
          v-for="day in props.statement.days"
          :key="day.date"
          class="flex min-h-16 flex-col gap-1 border-b border-default py-2 last:border-b-0"
        >
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <ULink
              v-if="props.dayLink"
              :to="props.dayLink(day.date)"
              class="font-medium text-highlighted"
            >
              {{ dateLabel(day.date) }}
            </ULink>
            <span
              v-else
              class="font-medium text-highlighted"
            >
              {{ dateLabel(day.date) }}
            </span>
            <span class="tabular-nums text-muted">{{ t(`${KEY}.statement.worked_of`, { worked: hoursOf(day.quantities.worked ?? 0), expected: hoursOf(day.quantities.expected ?? 0) }) }}</span>
          </div>
          <span class="text-sm tabular-nums text-muted">{{ marksOf(day) || t(`${KEY}.day.no_marks`) }}</span>
          <span
            v-if="attentionOf(day)"
            class="flex items-center gap-1 text-sm text-warning"
          >
            <UIcon
              name="i-lucide-triangle-alert"
              class="size-4"
            />
            {{ attentionOf(day) }}
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>
