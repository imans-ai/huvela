<script setup lang="ts">
/**
 * An Approval Case's route as a compact stage track, for the page of the request the case decides
 * (the Movement page first): each stage's name and state, the current one marked, and a link to the
 * case page with the seats, decisions and the decision form. It reads the case itself; to a viewer
 * the case does not concern, the route is a line saying so, and the link stays.
 */
import { computed } from 'vue';
import { StageTrack, useStageTrackCopy } from '../visual';
import { useCaseTrail } from './queries';
import { caseStages } from './track';

const props = defineProps<{ caseId: string }>();

const { t } = useI18n();
const trail = useCaseTrail(() => props.caseId);
const copy = useStageTrackCopy(() => t('huvela.approvals.track.title'));
const stages = computed(() => (trail.data ? caseStages(trail.data, t, t('huvela.approvals.panel.someone')) : []));
</script>

<template>
  <div class="flex flex-col gap-3">
    <USkeleton
      v-if="trail.status === 'loading'"
      class="h-16 w-full"
    />
    <StageTrack
      v-else-if="trail.status === 'ready' || trail.status === 'empty'"
      :stages="stages"
      :copy="copy"
      compact
    />
    <p
      v-else-if="trail.status === 'error'"
      class="text-sm text-muted"
    >
      {{ trail.message }}
    </p>
    <p
      v-else
      class="flex items-center gap-2 text-sm text-muted"
    >
      <UIcon
        name="i-lucide-eye-off"
        class="size-4"
      />
      {{ t('huvela.approvals.track.hidden') }}
    </p>
    <div>
      <UButton
        :label="t('huvela.approvals.track.open_case')"
        :to="`/huvela/approvals/${caseId}`"
        icon="i-lucide-arrow-right"
        color="neutral"
        variant="outline"
      />
    </div>
  </div>
</template>
