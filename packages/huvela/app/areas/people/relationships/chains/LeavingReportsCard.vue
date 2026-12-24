<script setup lang="ts">
/**
 * Home's "Leaving your team" card: a manager's reports whose last day is today or ahead (within
 * sixty days), with that day. Each opens the report's page under My team. Nothing about why.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../../../kernel/time';
import { reportsOf } from './types';

const props = withDefaults(defineProps<{ data?: unknown }>(), { data: undefined });

const { t } = useI18n();
const format = useTimeFormat();
const reports = computed(() => reportsOf(props.data));
</script>

<template>
  <UCard>
    <ImansSectionHeader
      :title="t('huvela.people.relationships_chains.home.title')"
      :description="t('huvela.people.relationships_chains.home.description', { count: reports.length }, reports.length)"
    />
    <ul class="flex flex-col divide-y divide-default">
      <li
        v-for="report in reports"
        :key="report.relationshipId"
        class="flex items-center justify-between gap-3 py-2"
      >
        <ULink
          :to="`/huvela/team/${report.relationshipId}`"
          class="font-medium text-highlighted"
        >
          {{ report.name }}
        </ULink>
        <span class="text-sm text-muted">
          {{ t('huvela.people.relationships_chains.home.last_day', { date: format.date(report.lastDay) }) }}
        </span>
      </li>
    </ul>
  </UCard>
</template>
