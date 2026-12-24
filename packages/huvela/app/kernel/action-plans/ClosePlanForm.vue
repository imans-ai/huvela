<script setup lang="ts">
/**
 * Closes a plan: completed (every action closed), not pursued (with the reason, which is shown with
 * the plan) or cancelled. A draft can only be cancelled. Open actions are dropped with the reason.
 */
import { computed, ref, watch } from 'vue';
import { usePlanCommands } from './queries';
import { PLAN_OUTCOMES, type PlanOutcome, type PlanView } from './types';

const props = withDefaults(defineProps<{ plan?: PlanView | null }>(), { plan: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'action-plans-close-form';
const outcome = ref<PlanOutcome>('completed');
const reason = ref('');
const formError = ref<string | null>(null);
const { close } = usePlanCommands(() => props.plan?.id ?? '');

const allowed = computed((): readonly PlanOutcome[] => (props.plan?.state === 'draft' ? ['cancelled'] : PLAN_OUTCOMES));
const outcomeItems = computed(() => allowed.value.map(value => ({
  value,
  label: t(`huvela.action_plans.outcomes.${value}`),
  description: t(`huvela.action_plans.outcomes.${value}_description`),
})));
const openActions = computed(() => props.plan?.progress?.open ?? 0);

watch(open, (opened) => {
  if (!opened) return;
  outcome.value = allowed.value[0] ?? 'cancelled';
  reason.value = '';
  formError.value = null;
});

async function onSubmit() {
  if (!props.plan) return;
  const saved = await close.run({ outcome: outcome.value, reason: reason.value.trim() || null }, { expectedVersion: props.plan.version });
  if (!saved) {
    formError.value = close.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.action_plans.close.title', { title: plan?.title ?? '' })"
    :form-id="formId"
    :submit-label="t('huvela.action_plans.close.submit')"
    :loading="close.pending"
    :dirty="reason !== ''"
  >
    <template #intro>
      {{ t('huvela.action_plans.close.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="outcome"
        :label="t('huvela.action_plans.fields.outcome')"
        required
      >
        <URadioGroup
          v-model="outcome"
          :items="outcomeItems"
        />
      </UFormField>
      <UAlert
        v-if="openActions > 0 && outcome !== 'completed'"
        :title="t('huvela.action_plans.close.drops', { count: openActions }, openActions)"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
      />
      <UFormField
        name="reason"
        :label="t('huvela.action_plans.fields.reason')"
        :description="outcome === 'not_pursued' ? t('huvela.action_plans.close.reason_shown') : undefined"
        :hint="outcome === 'not_pursued' ? undefined : t('huvela.action_plans.fields.optional')"
        :required="outcome === 'not_pursued'"
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="3"
          :maxlength="2000"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
