<script setup lang="ts">
/**
 * "Add to my plan": pick one of the viewer's released reviews, see the objectives its competency
 * gaps propose, tick the ones to keep and confirm. Nothing is written before the confirmation: the
 * objectives join the live plan, or start a new plan with the title given here.
 *
 * @example
 * <ProposalSlideover v-model:open="open" :plan-id="plans.active?.id ?? null" @confirmed="refresh" />
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { useMyReviews } from '../reviews';
import ProposalObjectives from './ProposalObjectives.vue';
import { useDraftPlan, usePlanCommands } from './queries';
import type { ProposedObjective } from './types';

const props = defineProps<{
  /** The live plan the objectives join; `null`: confirming drafts one. */
  planId: string | null;
  reviewId?: string;
}>();
const emit = defineEmits<{ confirmed: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const reviews = useMyReviews();
const draft = useDraftPlan();
const commands = usePlanCommands(() => props.planId ?? '');
const chosen = ref<ProposedObjective[]>([]);

interface ProposalFormState {
  reviewId: string;
  title: string;
}

const schema = z.object({
  reviewId: z.string().min(1, 'required'),
  title: z.string().max(200),
});

const form = useImansForm(schema, { reviewId: '', title: '' } as ProposalFormState);
let idempotencyKey: string | undefined;

watch(open, (opened) => {
  if (opened) {
    idempotencyKey = undefined;
    form.reset({ reviewId: props.reviewId ?? '', title: '' });
    chosen.value = [];
  }
}, { immediate: true });

const released = computed(() => (reviews.data ?? []).filter(row => row.state === 'released'));
const reviewItems = computed(() => released.value.map(row => ({ value: row.id, label: row.cycleName })));
const pending = computed(() => draft.pending || commands.saveObjective.pending);

const toInput = (item: ProposedObjective) => ({
  kind: item.kind,
  competencyId: item.competencyId,
  targetLevel: item.targetLevel,
  sourceResultVersionId: item.sourceResultVersionId,
});

async function onSubmit(): Promise<void> {
  if (chosen.value.length === 0) {
    form.formError.value = t('huvela.performance.development.proposal.choose_one');
    return;
  }
  const key = idempotencyKey ??= crypto.randomUUID();
  if (props.planId === null) {
    if (form.state.title.trim() === '') {
      form.formError.value = t('huvela.performance.development.proposal.title_required');
      return;
    }
    const drafted = await draft.run({ title: form.state.title, targetOn: null, objectives: chosen.value.map(toInput) }, { idempotencyKey: key });
    if (!drafted) {
      form.formError.value = draft.message ?? null;
      return;
    }
  }
  else {
    for (const item of chosen.value) {
      const saved = await commands.saveObjective.run(toInput(item), { idempotencyKey: `${key}:${item.sourceResultVersionId}:${item.competencyId}` });
      if (!saved) {
        form.formError.value = commands.saveObjective.message ?? null;
        return;
      }
    }
  }
  form.markSaved();
  open.value = false;
  emit('confirmed');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.performance.development.proposal.title')"
    :form-id="form.id"
    :submit-label="t('huvela.performance.development.proposal.submit')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.performance.development.proposal.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="reviewId"
        :label="t('huvela.performance.development.proposal.review')"
        :description="reviewItems.length === 0 ? t('huvela.performance.development.proposal.no_reviews') : undefined"
        required
      >
        <USelect
          v-model="form.state.reviewId"
          class="w-full"
          :items="reviewItems"
          :disabled="reviewItems.length === 0"
        />
      </UFormField>
      <ProposalObjectives
        v-if="form.state.reviewId"
        :key="form.state.reviewId"
        v-model="chosen"
        :review-id="form.state.reviewId"
      />
      <UFormField
        v-if="props.planId === null"
        name="title"
        :label="t('huvela.performance.development.draft.name')"
        :description="t('huvela.performance.development.proposal.new_plan')"
        required
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
