<script setup lang="ts">
/**
 * A route read on its own, with the same stage track as the case page: when it applies (for a
 * variant), its stages in order with their seats, quorum and the lock of a stage a Country Pack
 * requires, the selected stage's due rule, reminder, escalation and conditions docked beneath, and
 * the fallback holder with the expiry. Horizontal from `@3xl`, vertical below.
 */
import { computed, ref } from 'vue';
import { StageTrack, useStageTrackCopy } from '../visual';
import type { Condition, RouteDefinition } from './forms';
import { type RequiredStages, conditionsText, expiryText, routeStages, ruleInWords, stageSummary } from './route-flow';
import { useRouteWords } from './words';

const props = defineProps<{
  definition: RouteDefinition;
  /** A variant's conditions; absent for the default route. */
  conditions?: readonly Condition[];
  requiredStages: RequiredStages;
  /** The track's accessible name. */
  title: string;
}>();

const { t } = useI18n();
const words = useRouteWords();
const copy = useStageTrackCopy(() => props.title);
const stages = computed(() => routeStages(props.definition, words, props.requiredStages));
const selected = ref<string>();

/** The docked stage's details, as a list of one (or none) for the template. */
const detailsOf = (id: string) => stages.value.filter(stage => stage.id === id).map(stage => stageSummary(stage.definition, words));
const applies = computed(() => (props.conditions ? conditionsText(props.conditions, words) ?? t('huvela.approvals.flow.always') : null));
const fallback = computed(() => t('huvela.approvals.routes.fallback', { rule: ruleInWords(props.definition.fallback, words) ?? '' }));
const expiry = computed(() => expiryText(props.definition.expiry, words.t));
</script>

<template>
  <div class="flex flex-col gap-3">
    <p
      v-if="applies"
      class="text-sm"
    >
      <span class="font-medium">{{ t('huvela.approvals.editor.applies_when') }}:</span> {{ applies }}
    </p>
    <StageTrack
      v-model:selected="selected"
      :stages="stages"
      :copy="copy"
    >
      <template #stage="{ stage }">
        <dl
          v-for="(summary, summaryIndex) in detailsOf(stage.id)"
          :key="summaryIndex"
          class="grid grid-cols-1 gap-2 rounded-md border border-default p-3 text-sm @3xl:grid-cols-2"
        >
          <div>
            <dt class="text-muted">
              {{ t('huvela.approvals.flow.diff.due') }}
            </dt>
            <dd>{{ summary.due ?? t('huvela.approvals.flow.no_due') }}</dd>
          </div>
          <div v-if="summary.reminder">
            <dt class="text-muted">
              {{ t('huvela.approvals.flow.diff.reminder') }}
            </dt>
            <dd>{{ summary.reminder }}</dd>
          </div>
          <div v-if="summary.escalation">
            <dt class="text-muted">
              {{ t('huvela.approvals.flow.diff.escalation') }}
            </dt>
            <dd>{{ summary.escalation }}</dd>
          </div>
          <div v-if="summary.conditions">
            <dt class="text-muted">
              {{ t('huvela.approvals.editor.stage_applies_when') }}
            </dt>
            <dd>{{ summary.conditions }}</dd>
          </div>
        </dl>
      </template>
    </StageTrack>
    <p class="text-sm text-muted">
      {{ fallback }} · {{ expiry }}
    </p>
  </div>
</template>
