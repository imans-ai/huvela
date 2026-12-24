<script setup lang="ts">
/**
 * The objectives one released review proposes from its competency gaps, each with the level
 * expected and the level the review assessed, to tick before confirming. Reading the proposal
 * writes nothing. `v-model` is the ticked objectives.
 *
 * @example
 * <ProposalObjectives v-model="chosen" :review-id="reviewId" />
 */
import { computed, watch } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { textIn } from './model';
import { useProposal } from './queries';
import type { ProposedObjective } from './types';

const props = defineProps<{ reviewId: string }>();
const chosen = defineModel<ProposedObjective[]>({ default: () => [] });

const { t, locale } = useI18n();
const proposal = useProposal(() => props.reviewId);
const objectives = computed(() => proposal.data?.objectives ?? []);

watch(objectives, (list) => {
  chosen.value = [...list];
}, { immediate: true });

function toggle(item: ProposedObjective, on: boolean | 'indeterminate'): void {
  chosen.value = on === true
    ? [...chosen.value.filter(entry => entry.competencyId !== item.competencyId), item]
    : chosen.value.filter(entry => entry.competencyId !== item.competencyId);
}
</script>

<template>
  <HuvelaRegion :query="proposal">
    <template #default>
      <p
        v-if="objectives.length === 0"
        class="text-sm text-muted"
      >
        {{ t('huvela.performance.development.proposal.none') }}
      </p>
      <ul
        v-else
        role="list"
        class="flex flex-col gap-3"
      >
        <li
          v-for="item in objectives"
          :key="item.competencyId"
          class="flex min-h-16 items-start gap-3 rounded-md border border-default p-4"
        >
          <UCheckbox
            :model-value="chosen.some(entry => entry.competencyId === item.competencyId)"
            :label="textIn(item.name, locale)"
            :description="t('huvela.performance.development.proposal.gap', { target: item.targetLevel, assessed: item.assessedLevel ?? '—' })"
            @update:model-value="(value) => toggle(item, value)"
          />
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
