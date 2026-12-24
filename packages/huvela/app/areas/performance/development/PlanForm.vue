<script setup lang="ts">
/**
 * Drafts a Development Plan: a title and an optional target date. The viewer's own plan is active
 * at once and their manager is told; a plan a manager drafts for a report (`person` given) waits
 * for the report to accept it, or for the manager to activate it when the report has no user
 * account. Objectives proposed from a review come in `objectives`.
 *
 * @example
 * <PlanForm v-model:open="open" :person="{ personId, displayName }" @drafted="refresh" />
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useDraftPlan } from './queries';
import type { ObjectiveInput } from './types';

const props = withDefaults(defineProps<{
  /** The report a manager drafts for; `null`: the viewer's own plan. */
  person?: { personId: string; displayName: string | null } | null;
  /** Objectives to start with (a proposal from a review, confirmed). */
  objectives?: readonly ObjectiveInput[];
}>(), { person: null, objectives: () => [] });
const emit = defineEmits<{ drafted: [planId: string] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const draft = useDraftPlan();

interface DraftState {
  title: string;
  targetOn: string;
}

const schema = z.object({
  title: z.string().trim().min(1, 'required').max(200),
  targetOn: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'date'),
});

const initial = (): DraftState => ({ title: '', targetOn: '' });
const form = useImansForm(schema, initial());
const idempotencyKey = computed(() => `performance-plan-${form.id}`);

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

async function onSubmit(): Promise<void> {
  const drafted = await draft.run({
    personId: props.person?.personId ?? null,
    title: form.state.title,
    targetOn: form.state.targetOn === '' ? null : form.state.targetOn,
    objectives: props.objectives.length > 0 ? [...props.objectives] : null,
  }, { idempotencyKey: idempotencyKey.value });
  if (!drafted) {
    form.formError.value = draft.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('drafted', drafted.id);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="props.person ? t('huvela.performance.development.draft.title_for', { name: props.person.displayName ?? '—' }) : t('huvela.performance.development.draft.title')"
    :form-id="form.id"
    :submit-label="props.person ? t('huvela.performance.development.draft.submit_for') : t('huvela.performance.development.draft.submit')"
    :loading="draft.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ props.person ? t('huvela.performance.development.draft.intro_manager') : t('huvela.performance.development.draft.intro_person') }}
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
        name="title"
        :label="t('huvela.performance.development.draft.name')"
        :description="t('huvela.performance.development.draft.name_help')"
        required
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="targetOn"
        :label="t('huvela.performance.development.draft.target')"
      >
        <UInput
          v-model="form.state.targetOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <p
        v-if="props.objectives.length > 0"
        class="text-sm text-muted"
      >
        {{ t('huvela.performance.development.draft.with_objectives', { count: props.objectives.length }, props.objectives.length) }}
      </p>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
