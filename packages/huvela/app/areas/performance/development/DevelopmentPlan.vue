<script setup lang="ts">
/**
 * A Person's Development Plans as the viewer reads them: the draft waiting for acceptance, the
 * active plan, and the completed and cancelled ones folded below. The Person may start a plan and
 * add objectives proposed from a released review; their manager may draft one for them. A mentor
 * sees only their own actions. Used by `/huvela/me/growth/plan`, the Person Record tab
 * "Development" and My team › Growth.
 *
 * @example
 * <DevelopmentPlan :plans="data" @changed="query.refresh()" />
 */
import { computed, ref } from 'vue';
import PlanCard from './PlanCard.vue';
import PlanForm from './PlanForm.vue';
import ProposalSlideover from './ProposalSlideover.vue';
import type { PersonPlans } from './types';

const props = defineProps<{ plans: PersonPlans; reviewId?: string }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const drafting = ref(false);
const canPropose = computed(() => props.plans.lens === 'person' && (props.plans.canDraft || props.plans.active?.can.edit === true));
const proposing = ref(canPropose.value && !!props.reviewId);

const forReport = computed(() => (props.plans.lens === 'manager' ? { personId: props.plans.person.personId, displayName: props.plans.person.displayName } : null));
const livePlanId = computed(() => props.plans.active?.id ?? null);
const nothing = computed(() => !props.plans.active && !props.plans.draft && props.plans.past.length === 0);
</script>

<template>
  <div class="flex flex-col gap-6">
    <p
      v-if="plans.lens === 'mentor'"
      class="text-sm text-muted"
    >
      {{ t('huvela.performance.development.lens.mentor') }}
    </p>
    <div
      v-if="plans.canDraft || plans.lens === 'person'"
      class="flex flex-wrap gap-2"
    >
      <UButton
        v-if="plans.canDraft"
        icon="i-lucide-plus"
        :label="forReport ? t('huvela.performance.development.draft.submit_for') : t('huvela.performance.development.draft.start')"
        @click="drafting = true"
      />
      <UButton
        v-if="canPropose"
        icon="i-lucide-clipboard-list"
        color="neutral"
        variant="outline"
        :label="t('huvela.performance.development.proposal.open')"
        @click="proposing = true"
      />
    </div>
    <ImansEmptyState
      v-if="nothing"
      icon="i-lucide-trending-up"
      :heading-level="2"
      :title="t('huvela.performance.development.empty.title')"
      :description="plans.canDraft ? t('huvela.performance.development.empty.description_can') : t('huvela.performance.development.empty.description')"
    />
    <PlanCard
      v-if="plans.draft"
      :plan="plans.draft"
      @changed="emit('changed')"
    />
    <PlanCard
      v-if="plans.active"
      :plan="plans.active"
      @changed="emit('changed')"
    />
    <details v-if="plans.past.length > 0">
      <summary class="min-h-11 cursor-pointer py-2 text-sm text-muted">
        {{ t('huvela.performance.development.past', { count: plans.past.length }, plans.past.length) }}
      </summary>
      <div class="mt-2 flex flex-col gap-4">
        <PlanCard
          v-for="plan in plans.past"
          :key="plan.id"
          :plan="plan"
          @changed="emit('changed')"
        />
      </div>
    </details>
    <PlanForm
      v-model:open="drafting"
      :person="forReport"
      @drafted="emit('changed')"
    />
    <ProposalSlideover
      v-if="canPropose"
      v-model:open="proposing"
      :plan-id="livePlanId"
      :review-id="reviewId"
      @confirmed="emit('changed')"
    />
  </div>
</template>
