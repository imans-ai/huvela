<script setup lang="ts">
/**
 * HR's list of Hiring Cases (`/huvela/journeys/hiring`): the soonest first day first, each with its
 * state, how many sections are done or came back, and whether the person is Cleared to Start (the
 * board's "not cleared to start" worklist is the `ready` and `formalized` rows marked not cleared).
 * Each row opens the case.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import ClearanceBadge from './ClearanceBadge.vue';
import { type HiringCaseFilter, useHiringCases } from './queries';
import { CASE_STATES, CASE_STATE_COLORS } from './types';

const { t } = useI18n();
const format = useTimeFormat();

const FILTERS = ['open', 'not_cleared', ...CASE_STATES] as const;
type Filter = (typeof FILTERS)[number];
const filter = ref<Filter>('open');
const query = computed<HiringCaseFilter>(() => {
  if (filter.value === 'open') return {};
  if (filter.value === 'not_cleared') return { cleared: 'not_cleared' };
  return { state: filter.value };
});
const cases = useHiringCases(query);
const filterLabel = (value: Filter) => {
  if (value === 'open') return t('huvela.journeys.hiring.list.all');
  if (value === 'not_cleared') return t('huvela.journeys.hiring.list.not_cleared');
  return t(`huvela.journeys.hiring.states.${value}`);
};
const filterItems = computed(() => FILTERS.map(value => ({ value, label: filterLabel(value) })));
/** "In progress": everything but the closed cases, which the other filters show. */
const rows = computed(() => (cases.data ?? []).filter(row => filter.value !== 'open' || (row.state !== 'cancelled' && row.state !== 'formalized')));
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-center gap-2">
      <USelect
        v-model="filter"
        :items="filterItems"
        :aria-label="t('huvela.journeys.hiring.list.filter')"
        class="w-full @3xl:w-64"
      />
    </div>
    <HuvelaRegion
      :query="cases"
      :empty="{ icon: 'i-lucide-user-plus', title: t('huvela.journeys.hiring.list.empty_title'), description: t('huvela.journeys.hiring.list.empty_description') }"
    >
      <template #default>
        <p
          v-if="rows.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.journeys.hiring.list.no_results') }}
        </p>
        <ul
          v-else
          role="list"
          class="flex flex-col divide-y divide-default"
        >
          <li
            v-for="row in rows"
            :key="row.id"
          >
            <NuxtLink
              :to="`/huvela/journeys/hiring/${row.id}`"
              class="flex min-h-16 flex-col gap-1 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
            >
              <span class="flex flex-col gap-1">
                <span class="flex flex-wrap items-center gap-2">
                  <span class="font-medium text-highlighted">{{ row.personName ?? t('huvela.journeys.hiring.hidden') }}</span>
                  <UBadge
                    :label="t(`huvela.journeys.hiring.states.${row.state}`)"
                    :color="CASE_STATE_COLORS[row.state]"
                    variant="subtle"
                  />
                </span>
                <span class="text-sm text-muted">
                  <template v-if="row.start">{{ t('huvela.journeys.hiring.case.starts_on', { date: format.date(row.start) }) }} · </template>
                  {{ t('huvela.journeys.hiring.list.progress', { done: row.progress.done, asked: row.progress.asked }) }}
                  <template v-if="row.progress.returned > 0"> · {{ t('huvela.journeys.hiring.list.returned', { count: row.progress.returned }, row.progress.returned) }}</template>
                </span>
              </span>
              <ClearanceBadge
                v-if="row.cleared"
                :state="row.cleared"
              />
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </div>
</template>
