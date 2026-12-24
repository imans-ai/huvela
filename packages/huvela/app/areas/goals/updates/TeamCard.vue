<script setup lang="ts">
/**
 * Home card `goals.team`: for a manager, how many of their reports' goals are Stale or declared at
 * risk or off track, and how many reports changed manager (goals to review), with a link to Team
 * goals. Counts only, never a title or anyone's progress; the server hides the card for someone
 * with no reports or nothing to act on.
 */
import { computed } from 'vue';
import type { TeamCardData } from './model';

const props = withDefaults(defineProps<{ data?: TeamCardData | null }>(), { data: null });
const { t } = useI18n();
const KEY = 'huvela.goals.updates.home';
const counts = computed(() => props.data ?? { stale: 0, atRisk: 0, toReview: 0 });
</script>

<template>
  <UCard>
    <ImansSectionHeader :title="t(`${KEY}.team_title`)">
      <template #actions>
        <UButton
          :label="t(`${KEY}.team_open`)"
          icon="i-lucide-users"
          color="neutral"
          variant="outline"
          to="/huvela/team/goals"
        />
      </template>
    </ImansSectionHeader>
    <ul
      role="list"
      class="mt-3 flex flex-col gap-1 text-sm"
    >
      <li v-if="counts.toReview > 0">
        {{ t(`${KEY}.to_review`, { count: counts.toReview }, counts.toReview) }}
      </li>
      <li v-if="counts.stale > 0">
        {{ t(`${KEY}.team_stale`, { count: counts.stale }, counts.stale) }}
      </li>
      <li v-if="counts.atRisk > 0">
        {{ t(`${KEY}.at_risk`, { count: counts.atRisk }, counts.atRisk) }}
      </li>
    </ul>
  </UCard>
</template>
