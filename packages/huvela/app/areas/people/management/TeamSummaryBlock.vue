<script setup lang="ts">
/**
 * The team summary on "My team": the counts other areas contribute (`registerTeamSummarySource` on
 * the server), each a large row that opens the area's own My team page. Counts only, over the team
 * as of today. Shown once it has something to count, or when the read fails (with a retry); while
 * loading, and when no source counts anything, it takes no room.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTeamSummary } from './queries';

const { t } = useI18n();
const summary = useTeamSummary();
const shown = computed(() => summary.status === 'ready' || summary.status === 'error');
</script>

<template>
  <section
    v-if="shown"
    class="flex flex-col gap-3"
  >
    <ImansSectionHeader
      :title="t('huvela.people.contributions.team_summary.title')"
      :description="t('huvela.people.contributions.team_summary.description')"
    />
    <HuvelaRegion
      :query="summary"
      :skeleton-rows="1"
    >
      <template #default="{ data }">
        <ul class="flex flex-col divide-y divide-default rounded-md border border-default">
          <li
            v-for="item in data.items"
            :key="item.key"
          >
            <NuxtLink
              :to="item.to"
              class="flex min-h-16 items-center justify-between gap-3 p-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
            >
              <span class="text-sm text-highlighted">{{ t(item.labelKey, { count: item.count }, item.count) }}</span>
              <UIcon
                name="i-lucide-chevron-right"
                class="size-5 text-muted"
              />
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
</template>
