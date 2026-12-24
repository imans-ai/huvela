<script setup lang="ts">
/**
 * Who would decide the Movement: the route the request would take, as a stage track with the people
 * each stage would ask today ("You, then HR" in one line above it). Selecting a stage says how it
 * is decided. It reads nothing itself: the route comes with the consequence panel's answer, and the
 * case opened on sending re-resolves its people when each stage starts.
 */
import { computed, ref } from 'vue';
import { quorumText, stageName } from '../../../../kernel/approvals';
import { useTimeFormat } from '../../../../kernel/time';
import { StageTrack, useStageTrackCopy } from '../../../../kernel/visual';
import { type RouteWords, routeStages, routeSummary } from './route-track';
import type { RoutePreviewView } from './types';

const props = defineProps<{ route: RoutePreviewView }>();

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.people.movements_engine.consequence';
const copy = useStageTrackCopy(() => t(`${KEY}.approvers`));
const selected = ref<string>();

const words = computed<RouteWords>(() => ({
  stageName: stage => stageName(stage, t),
  quorum: stage => quorumText(stage.quorum, t),
  fallback: t(`${KEY}.route.fallback`),
  soleAuthority: t(`${KEY}.route.sole_authority`),
  nobody: t(`${KEY}.route.nobody`),
  you: t(`${KEY}.route.you`),
  someone: t(`${KEY}.someone`),
  then: (previous, next) => t(`${KEY}.route.then`, { previous, next }),
}));
const stages = computed(() => routeStages(props.route, words.value));
const summary = computed(() => routeSummary(props.route, words.value));
const preview = computed(() => new Map(props.route.stages.map(stage => [stage.key, stage])));

function explain(id: string): string {
  const stage = preview.value.get(id);
  if (!stage) return '';
  if (stage.decidedBy === 'blocked') return t(`${KEY}.nobody`);
  if (stage.decidedBy === 'fallback') return t(`${KEY}.route.explain.fallback`);
  if (stage.decidedBy === 'sole_authority') return t(`${KEY}.route.explain.sole_authority`);
  return t(`${KEY}.route.explain.seats`, { count: stage.approvers.length }, stage.approvers.length);
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <p class="text-sm font-medium text-default">
      {{ summary }}
    </p>
    <StageTrack
      v-model:selected="selected"
      :stages="stages"
      :copy="copy"
    >
      <template #stage="{ stage }">
        <p class="text-sm text-muted">
          {{ explain(stage.id) }}
        </p>
      </template>
    </StageTrack>
    <p class="text-xs text-dimmed">
      {{ t(`${KEY}.as_of`, { date: format.date(route.asOf) }) }}
    </p>
  </div>
</template>
