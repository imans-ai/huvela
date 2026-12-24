<script setup lang="ts">
/**
 * A clause of a Collective Agreement in a slideover: a new clause with its first version, or the
 * next version of a clause (which replaces the draft waiting for approval, if any). The literal
 * text is kept as signed; a clause on a Rule Parameter takes the typed value, or none when the text
 * cannot be typed (a narrative clause, which forces review). The economic effect defaults to the
 * agreement's term and may start before the version is approved (a retroactive clause). A version
 * is saved as a draft; approving it is a separate, deliberate step.
 */
import { computed, watch } from 'vue';
import { useAddClause, useDraftClauseVersion } from './agreements-queries';
import {
  type AgreementDetail, type ClauseView, NONE, clauseParameterKey, clauseSchema, clauseState, clauseVersionInput, showRefusal,
} from './agreements-types';

const props = withDefaults(defineProps<{ agreement: AgreementDetail; clause?: ClauseView | null }>(), { clause: null });
const emit = defineEmits<{ saved: [agreement: AgreementDetail] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => props.clause !== null);
const form = useImansForm(clauseSchema, clauseState(props.clause));

watch(open, (opened) => {
  if (!opened) return;
  form.reset(clauseState(props.clause));
});

const parameter = computed(() => props.agreement.parameters.find(item => item.key === clauseParameterKey(form.state)));
const parameterItems = computed(() => [
  { value: NONE, label: t('huvela.agreements.clauses.no_parameter') },
  ...props.agreement.parameters.map(item => ({ value: item.key, label: t(item.labelKey) })),
]);
const valueHelp = computed(() => (parameter.value ? t(`huvela.agreements.clauses.value_help.${parameter.value.unit}`) : undefined));

const add = useAddClause();
const draft = useDraftClauseVersion();
const pending = computed(() => add.pending || draft.pending);

async function onSubmit() {
  const version = clauseVersionInput(form.state, parameter.value);
  const options = { expectedVersion: props.agreement.version };
  const saved = props.clause
    ? await draft.run({ ...version, clauseId: props.clause.id }, options)
    : await add.run({ ...version, agreementId: props.agreement.id, number: form.state.number.trim(), title: form.state.title.trim(), parameterKey: clauseParameterKey(form.state) }, options);
  if (!saved) {
    showRefusal(form, props.clause ? draft : add, Object.keys(form.state));
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="editing ? t('huvela.agreements.clauses.version_title') : t('huvela.agreements.clauses.create_title')"
    :form-id="form.id"
    :submit-label="t('huvela.agreements.clauses.save_draft')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.agreements.clauses.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <p
        v-if="clause"
        class="text-sm text-muted"
      >
        {{ t('huvela.agreements.clauses.editing', { number: clause.number, title: clause.title }) }}
      </p>
      <template v-else>
        <UFormField
          name="number"
          :label="t('huvela.agreements.clauses.number')"
          required
        >
          <UInput
            v-model="form.state.number"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="title"
          :label="t('huvela.agreements.clauses.title')"
          required
        >
          <UInput
            v-model="form.state.title"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="parameterKey"
          :label="t('huvela.agreements.clauses.parameter')"
          :description="t('huvela.agreements.clauses.parameter_help')"
        >
          <USelect
            v-model="form.state.parameterKey"
            class="w-full"
            :items="parameterItems"
          />
        </UFormField>
      </template>
      <UFormField
        name="text"
        :label="t('huvela.agreements.clauses.text')"
        :description="t('huvela.agreements.clauses.text_help')"
        required
      >
        <UTextarea
          v-model="form.state.text"
          class="w-full"
          :rows="5"
        />
      </UFormField>
      <UFormField
        v-if="parameter"
        name="value"
        :label="t('huvela.agreements.clauses.value')"
        :description="valueHelp"
        :hint="t('huvela.agreements.clauses.value_hint')"
      >
        <UInput
          v-model="form.state.value"
          class="w-full"
          inputmode="decimal"
        />
      </UFormField>
      <UFormField
        name="effectFrom"
        :label="t('huvela.agreements.clauses.effect_from')"
        :description="t('huvela.agreements.clauses.effect_help')"
      >
        <UInput
          v-model="form.state.effectFrom"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        name="effectTo"
        :label="t('huvela.agreements.clauses.effect_to')"
      >
        <UInput
          v-model="form.state.effectTo"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.agreements.clauses.note')"
        :hint="t('huvela.agreements.fields.optional')"
      >
        <UInput
          v-model="form.state.note"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
