<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { StageTrack, type Stage, useStageTrackCopy } from '../../../kernel/visual';

interface Progress {
  title: string;
  order: 'ordered' | 'free';
  state: string;
  steps: { key: string; title: string | null; required: boolean; state: 'satisfied' | 'available' | 'blocked' | 'optional'; overdue: boolean }[];
}
const props = defineProps<{ assignmentId: string }>();
const { t } = useI18n();
const k = 'huvela.learningPaths';
const query = useHuvelaQuery<Progress>('/api/huvela/ui/learning/path-progress', { query: () => ({ assignmentId: props.assignmentId }) });
const copy = useStageTrackCopy(() => t(`${k}.steps`));
const stages = (data: Progress): Stage[] => data.steps.map(step => ({ id: step.key, label: step.title ?? t(`${k}.unavailable`),
  state: step.state === 'satisfied' ? 'done' : step.state === 'available' && data.state !== 'withdrawn' ? 'current' : 'waiting',
  stateLabel: t(`${k}.state.${step.state}`), overdue: step.overdue }));
</script>

<template>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-route', title: t(`${k}.empty`) }"
  >
    <template #default="{ data }">
      <div class="space-y-4">
        <ImansSectionHeader :title="data.title" />
        <p>{{ t(`${k}.state.${data.state}`) }}</p>
        <StageTrack
          v-if="data.order === 'ordered'"
          :stages="stages(data)"
          :copy="copy"
        />
        <ol class="divide-y divide-default">
          <li
            v-for="step in data.steps"
            :key="step.key"
            class="min-h-16 space-y-1 py-2"
          >
            <p>{{ step.title ?? t(`${k}.unavailable`) }}</p>
            <p class="text-muted">
              {{ t(`${k}.${step.required ? 'required' : 'optional'}`) }} · {{ t(`${k}.state.${step.state}`) }}
              <template v-if="step.overdue">
                · {{ t('huvela.learning.delivery.states.overdue') }}
              </template>
            </p>
          </li>
        </ol>
      </div>
    </template>
  </HuvelaRegion>
</template>
