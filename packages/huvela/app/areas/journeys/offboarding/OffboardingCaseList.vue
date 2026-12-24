<script setup lang="ts">
/**
 * HR's list of Offboarding Cases (`/huvela/journeys/offboarding`): the soonest last day first, each
 * with its state, its Modality and whether it is disclosed. A manager's request not opened yet is a
 * neutral row that names nobody: HR opens it from here and only then reads who it is about. Each
 * named row opens the case.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { type OffboardingFilter, useOffboardingCases, useOffboardingCommands } from './queries';
import { type CaseSummary, OFFBOARDING_STATES, STATE_COLORS } from './types';

const { t } = useI18n();
const format = useTimeFormat();
const commands = useOffboardingCommands();
const KEY = 'huvela.journeys.offboarding';

const FILTERS = ['all', ...OFFBOARDING_STATES] as const;
type Filter = (typeof FILTERS)[number];
const filter = ref<Filter>('all');
const query = computed<OffboardingFilter>(() => (filter.value === 'all' ? {} : { state: filter.value }));
const cases = useOffboardingCases(query);
const filterItems = computed(() => FILTERS.map(value => ({ value, label: value === 'all' ? t(`${KEY}.list.all`) : t(`${KEY}.states.${value}`) })));
const openError = ref<string | null>(null);

async function openCase(row: CaseSummary): Promise<void> {
  openError.value = null;
  const opened = await commands.open.run({ caseId: row.id }, { expectedVersion: row.version });
  if (!opened) {
    openError.value = commands.open.message ?? null;
    return;
  }
  await navigateTo(`/huvela/journeys/offboarding/${row.id}`);
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-center gap-2">
      <USelect
        v-model="filter"
        :items="filterItems"
        :aria-label="t(`${KEY}.list.filter`)"
        class="w-full @3xl:w-64"
      />
    </div>
    <ImansFormError :message="openError" />
    <HuvelaRegion
      :query="cases"
      :empty="{ icon: 'i-lucide-log-out', title: t(`${KEY}.list.empty_title`), description: t(`${KEY}.list.empty_description`) }"
    >
      <template #default="{ data }">
        <ul
          role="list"
          class="flex flex-col divide-y divide-default"
        >
          <li
            v-for="row in data"
            :key="row.id"
          >
            <NuxtLink
              v-if="row.named"
              :to="`/huvela/journeys/offboarding/${row.id}`"
              class="flex min-h-16 flex-col gap-1 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
            >
              <span class="flex flex-col gap-1">
                <span class="flex flex-wrap items-center gap-2">
                  <span class="font-medium text-highlighted">{{ row.personName ?? t(`${KEY}.hidden`) }}</span>
                  <UBadge
                    :label="t(`${KEY}.states.${row.state}`)"
                    :color="STATE_COLORS[row.state]"
                    variant="subtle"
                  />
                  <UBadge
                    v-if="!row.disclosed"
                    icon="i-lucide-eye-off"
                    :label="t(`${KEY}.undisclosed`)"
                    color="neutral"
                    variant="outline"
                  />
                </span>
                <span class="text-sm text-muted">
                  <template v-if="row.modality">{{ t(`${KEY}.modalities.${row.modality}`) }}</template>
                  <template v-if="row.lastDayWorked"> · {{ t(`${KEY}.list.last_day`, { date: format.date(row.lastDayWorked) }) }}</template>
                </span>
              </span>
              <UIcon
                name="i-lucide-chevron-right"
                class="hidden size-5 text-muted @3xl:block"
              />
            </NuxtLink>
            <div
              v-else
              class="flex min-h-16 flex-col gap-2 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
            >
              <span class="flex flex-col gap-1">
                <span class="flex flex-wrap items-center gap-2">
                  <span class="font-medium text-highlighted">{{ t(`${KEY}.list.confidential`) }}</span>
                  <UBadge
                    :label="t(`${KEY}.states.${row.state}`)"
                    :color="STATE_COLORS[row.state]"
                    variant="subtle"
                  />
                </span>
                <span class="text-sm text-muted">{{ t(`${KEY}.list.confidential_help`) }}</span>
              </span>
              <UButton
                v-if="row.state === 'requested'"
                icon="i-lucide-folder-open"
                color="neutral"
                variant="outline"
                :label="t(`${KEY}.list.open`)"
                :loading="commands.open.pending"
                @click="openCase(row)"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </div>
</template>
