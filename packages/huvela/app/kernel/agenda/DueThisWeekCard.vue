<script setup lang="ts">
/**
 * Home's card of the DP calendar: how many items are overdue and due in the next seven days, and how
 * many of them are yours, with a link to the calendar.
 */
import { computed } from 'vue';
import type { DueThisWeekData } from './types';

const props = withDefaults(defineProps<{ data?: DueThisWeekData | null }>(), { data: null });

const { t } = useI18n();
const counts = computed(() => props.data ?? { overdue: 0, dueSoon: 0, mine: 0 });
</script>

<template>
  <UCard>
    <ImansSectionHeader
      :title="t('huvela.agenda.home.title')"
      :description="t('huvela.agenda.home.description')"
    />
    <ul class="flex flex-col gap-1 text-sm">
      <li :class="counts.overdue > 0 ? 'text-error' : 'text-muted'">
        {{ t('huvela.agenda.home.overdue', { count: counts.overdue }) }}
      </li>
      <li>{{ t('huvela.agenda.home.due_soon', { count: counts.dueSoon }) }}</li>
      <li class="text-muted">
        {{ t('huvela.agenda.home.mine', { count: counts.mine }) }}
      </li>
    </ul>
    <UButton
      :label="t('huvela.agenda.home.open')"
      to="/huvela/agenda"
      icon="i-lucide-calendar-check"
      color="neutral"
      variant="outline"
    />
  </UCard>
</template>
