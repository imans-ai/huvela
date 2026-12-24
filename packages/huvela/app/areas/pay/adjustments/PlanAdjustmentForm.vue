<script setup lang="ts">
/**
 * Plans a Collective Adjustment, in a slideover: the payroll analyst picks an approved readjustment
 * clause and a Legal Entity of its scope; the pack proposes one row per person and the page opens
 * the new adjustment. Nothing is applied until it is previewed, submitted and approved.
 */
import { computed, watch } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { usePlanAdjustment, useReadjustmentClauses } from './queries';
import { newCommandKey, planSchema } from './types';

const emit = defineEmits<{ planned: [id: string] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const clauses = useReadjustmentClauses();
const command = usePlanAdjustment();
const form = useImansForm(planSchema, { clauseVersionId: '', legalEntityId: '' });
let idempotencyKey = newCommandKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset({ clauseVersionId: '', legalEntityId: '' });
  idempotencyKey = newCommandKey();
  void clauses.refresh();
});

const clauseItems = computed(() => (clauses.data ?? []).map(clause => ({
  value: clause.clauseVersionId,
  label: t('huvela.pay.adjustments.plan.clause_option', {
    agreement: clause.agreementTitle,
    clause: clause.clauseNumber,
    date: format.date(clause.effectDate),
  }),
})));

const chosen = computed(() => (clauses.data ?? []).find(clause => clause.clauseVersionId === form.state.clauseVersionId) ?? null);
const entityItems = computed(() => (chosen.value?.legalEntities ?? [])
  .filter(entity => entity.adjustmentId === null)
  .map(entity => ({ value: entity.id, label: entity.name })));

watch(() => form.state.clauseVersionId, () => {
  const only = entityItems.value.length === 1 ? entityItems.value[0] : undefined;
  form.state.legalEntityId = only ? only.value : '';
});

async function onSubmit() {
  const clause = chosen.value;
  if (!clause) return;
  const planned = await command.run({ agreementId: clause.agreementId, clauseVersionId: clause.clauseVersionId, legalEntityId: form.state.legalEntityId }, { idempotencyKey });
  if (!planned) {
    form.clearErrors();
    form.formError.value = command.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  emit('planned', planned.id);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.pay.adjustments.plan.title')"
    :form-id="form.id"
    :submit-label="t('huvela.pay.adjustments.plan.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.pay.adjustments.plan.intro') }}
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
        v-if="clauses.status === 'empty'"
        class="text-sm text-muted"
      >
        {{ t('huvela.pay.adjustments.plan.no_clauses') }}
      </p>
      <UFormField
        name="clauseVersionId"
        :label="t('huvela.pay.adjustments.plan.clause')"
        :description="t('huvela.pay.adjustments.plan.clause_help')"
        required
      >
        <USelect
          v-model="form.state.clauseVersionId"
          class="w-full"
          :items="clauseItems"
          :loading="clauses.status === 'loading'"
        />
      </UFormField>
      <UFormField
        name="legalEntityId"
        :label="t('huvela.pay.adjustments.plan.legal_entity')"
        :description="chosen && entityItems.length === 0 ? t('huvela.pay.adjustments.plan.all_planned') : undefined"
        required
      >
        <USelect
          v-model="form.state.legalEntityId"
          class="w-full"
          :items="entityItems"
          :disabled="entityItems.length === 0"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
