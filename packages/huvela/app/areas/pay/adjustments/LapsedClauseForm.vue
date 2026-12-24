<script setup lang="ts">
/**
 * The decision on a lapsed clause for one Legal Entity, in a slideover: continue it as a Company
 * Policy from a date (a continued benefit may become contractual), stop it from a date, or keep it
 * provisionally until a review date. Base pay is never changed by it.
 */
import { computed, watch } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { showRowFailure } from './failure';
import { useDecideLapsedClause } from './queries';
import { LAPSED_DECISIONS, type LapsedClause, lapsedSchema } from './types';

const props = defineProps<{ clause: LapsedClause | null; scope?: 'pay' | 'benefits' }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const command = useDecideLapsedClause(() => props.scope);
const initial = () => ({
  decision: props.clause?.decision?.decision ?? 'provisional_pending_successor' as const,
  from: props.clause?.decision?.from ?? props.clause?.lapsedOn ?? '',
  reviewOn: props.clause?.decision?.reviewOn ?? '',
  note: props.clause?.decision?.note ?? '',
});
const form = useImansForm(lapsedSchema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const decisionItems = computed(() => LAPSED_DECISIONS.map(value => ({
  value,
  label: t(`huvela.pay.adjustments.lapsed.decisions.${value}`),
  description: t(`huvela.pay.adjustments.lapsed.decision_help.${value}`),
})));
const provisional = computed(() => form.state.decision === 'provisional_pending_successor');

async function onSubmit() {
  const clause = props.clause;
  if (!clause) return;
  const saved = await command.run({
    clauseId: clause.clauseId,
    legalEntityId: clause.legalEntityId,
    decision: form.state.decision,
    from: provisional.value ? null : form.state.from || null,
    reviewOn: provisional.value ? form.state.reviewOn || null : null,
    note: form.state.note.trim() || null,
  }, clause.decision ? { expectedVersion: clause.decision.version } : {});
  if (!saved) {
    showRowFailure(form, command, Object.keys(form.state));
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
    :title="t('huvela.pay.adjustments.lapsed.form_title')"
    :form-id="form.id"
    :submit-label="t('huvela.pay.adjustments.lapsed.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      <span v-if="clause">
        {{ t('huvela.pay.adjustments.lapsed.form_intro', { agreement: clause.agreementTitle, clause: clause.clauseNumber, entity: clause.legalEntityName, date: format.date(clause.lapsedOn) }) }}
      </span>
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
        name="decision"
        :label="t('huvela.pay.adjustments.lapsed.decision')"
        required
      >
        <URadioGroup
          v-model="form.state.decision"
          :items="decisionItems"
        />
      </UFormField>
      <UFormField
        v-if="!provisional"
        name="from"
        :label="t('huvela.pay.adjustments.lapsed.from')"
        required
      >
        <UInput
          v-model="form.state.from"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-else
        name="reviewOn"
        :label="t('huvela.pay.adjustments.lapsed.review_on')"
        required
      >
        <UInput
          v-model="form.state.reviewOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UAlert
        v-if="form.state.decision === 'continue_as_policy'"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :description="t('huvela.pay.adjustments.lapsed.contractual_warning')"
      />
      <UFormField
        name="note"
        :label="t('huvela.pay.adjustments.lapsed.note')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
          maxlength="500"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
