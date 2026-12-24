<script setup lang="ts">
/**
 * Adds or changes an objective of a Development Plan: a competency with a target level (the current
 * level is read live, never typed), a free text, or a reference of a kind another area registers,
 * chosen with that area's picker. A reference objective is met when its kind says so, so its state
 * is only reopened or dropped here.
 *
 * @example
 * <ObjectiveForm v-model:open="open" :plan-id="plan.id" :objective="null" @saved="refresh" />
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { CompetencyPicker, useCompetencyLibrary } from '../../competencies';
import { textIn } from './model';
import { developmentPicker } from './pickers';
import { useDevelopmentOptions, usePlanCommands } from './queries';
import { OBJECTIVE_KINDS, OBJECTIVE_STATES, type ObjectiveKind, type ObjectiveState, type ObjectiveView } from './types';

const props = withDefaults(defineProps<{
  planId: string;
  /** The objective to change; `null` adds one. */
  objective?: ObjectiveView | null;
}>(), { objective: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const commands = usePlanCommands(() => props.planId);
const library = useCompetencyLibrary();
const options = useDevelopmentOptions();

interface ObjectiveFormState {
  kind: ObjectiveKind;
  competencyId: string;
  targetLevel: number;
  referenceKind: string;
  referenceId: string;
  text: string;
  state: ObjectiveState;
}

const schema = z.object({
  kind: z.enum(OBJECTIVE_KINDS),
  competencyId: z.string(),
  targetLevel: z.number().int().min(0),
  referenceKind: z.string(),
  referenceId: z.string(),
  text: z.string().max(4000),
  state: z.enum(OBJECTIVE_STATES),
});

const initial = (): ObjectiveFormState => ({
  kind: props.objective?.kind ?? 'text',
  competencyId: props.objective?.competency?.id ?? '',
  targetLevel: props.objective?.competency?.targetLevel ?? 0,
  referenceKind: props.objective?.reference?.kind ?? '',
  referenceId: props.objective?.reference?.id ?? '',
  text: props.objective?.text ?? '',
  state: props.objective?.state === 'met' && props.objective.kind === 'reference' ? 'open' : props.objective?.state ?? 'open',
});
const form = useImansForm(schema, initial());
let idempotencyKey: string | undefined;
const editing = computed(() => props.objective !== null);

watch(open, (opened) => {
  if (opened) {
    idempotencyKey = undefined;
    form.reset(initial());
  }
});

const referenceKinds = computed(() => (options.data?.referenceKinds ?? []).filter(kind => developmentPicker(kind.picker) !== null));
const kindItems = computed(() => OBJECTIVE_KINDS
  .filter(kind => kind !== 'reference' || referenceKinds.value.length > 0)
  .map(value => ({ value, label: t(`huvela.performance.development.objective_kinds.${value}`) })));
const referenceItems = computed(() => referenceKinds.value.map(kind => ({ value: kind.key, label: t(kind.labelKey) })));
const picker = computed(() => developmentPicker(referenceKinds.value.find(kind => kind.key === form.state.referenceKind)?.picker));
const competencies = computed(() => library.data?.competencies ?? []);
const levels = computed(() => competencies.value.find(row => row.id === form.state.competencyId)?.current.levels ?? []);
const levelItems = computed(() => levels.value.map(level => ({ value: level.level, label: `${level.level} · ${textIn(level.name, locale.value)}` })));
const stateItems = computed(() => OBJECTIVE_STATES
  .filter(state => state !== 'met' || props.objective?.kind !== 'reference')
  .map(value => ({ value, label: t(`huvela.performance.development.objective_states.${value}`) })));

async function onSubmit(): Promise<void> {
  const state = form.state;
  if (state.kind === 'competency' && (state.competencyId === '' || state.targetLevel < 1)) {
    form.formError.value = t('huvela.performance.development.objective.competency_required');
    return;
  }
  if (state.kind === 'text' && state.text.trim() === '') {
    form.formError.value = t('huvela.performance.development.objective.text_required');
    return;
  }
  const input = editing.value
    ? { objectiveId: props.objective!.id, text: state.text, state: state.state, ...(state.kind === 'competency' ? { targetLevel: state.targetLevel } : {}) }
    : {
        kind: state.kind,
        text: state.text,
        ...(state.kind === 'competency' ? { competencyId: state.competencyId, targetLevel: state.targetLevel } : {}),
        ...(state.kind === 'reference' ? { referenceKind: state.referenceKind, referenceId: state.referenceId } : {}),
      };
  idempotencyKey ??= crypto.randomUUID();
  const saved = await commands.saveObjective.run(input, editing.value ? { expectedVersion: props.objective!.version } : { idempotencyKey });
  if (!saved) {
    form.formError.value = commands.saveObjective.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="editing ? t('huvela.performance.development.objective.edit_title') : t('huvela.performance.development.objective.add_title')"
    :form-id="form.id"
    :submit-label="t('huvela.performance.development.objective.submit')"
    :loading="commands.saveObjective.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.performance.development.objective.intro') }}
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
        v-if="!editing"
        name="kind"
        :label="t('huvela.performance.development.objective.kind')"
        required
      >
        <USelect
          v-model="form.state.kind"
          class="w-full"
          :items="kindItems"
        />
      </UFormField>
      <template v-if="form.state.kind === 'competency'">
        <CompetencyPicker
          v-if="!editing"
          v-model="form.state.competencyId"
          name="competencyId"
          :label="t('huvela.performance.development.objective.competency')"
          :competencies="competencies"
        />
        <UFormField
          name="targetLevel"
          :label="t('huvela.performance.development.objective.target_level')"
          :description="t('huvela.performance.development.objective.target_level_help')"
          required
        >
          <USelect
            v-model="form.state.targetLevel"
            class="w-full"
            :items="levelItems"
            :disabled="levelItems.length === 0"
          />
        </UFormField>
      </template>
      <template v-if="form.state.kind === 'reference' && !editing">
        <UFormField
          name="referenceKind"
          :label="t('huvela.performance.development.objective.reference_kind')"
          required
        >
          <USelect
            v-model="form.state.referenceKind"
            class="w-full"
            :items="referenceItems"
          />
        </UFormField>
        <component
          :is="picker"
          v-if="picker"
          v-model="form.state.referenceId"
        />
      </template>
      <UFormField
        name="text"
        :label="form.state.kind === 'text' ? t('huvela.performance.development.objective.text') : t('huvela.performance.development.objective.note')"
        :description="t('huvela.performance.development.sensitive_warning')"
        :required="form.state.kind === 'text'"
      >
        <UTextarea
          v-model="form.state.text"
          class="w-full"
          :rows="3"
          autoresize
        />
      </UFormField>
      <UFormField
        v-if="editing"
        name="state"
        :label="t('huvela.performance.development.objective.state')"
      >
        <USelect
          v-model="form.state.state"
          class="w-full"
          :items="stateItems"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
