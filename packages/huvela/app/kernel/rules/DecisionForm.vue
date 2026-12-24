<script setup lang="ts">
/**
 * A person's Applicability Decision on one proposal, in a slideover: what the pack proposed and
 * why, and the outcome the person records (applies, does not apply, uncertain or conflict) with the
 * evidence they relied on. Evidence is required when the outcome differs from the proposal.
 */
import { computed, watch } from 'vue';
import { useConfirmApplicability } from './agreements-queries';
import { type DecisionFormState, type DecisionView, OUTCOMES, decisionSchema, showRefusal } from './agreements-types';

const props = defineProps<{ decision: DecisionView | null; title: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const initial = (): DecisionFormState => ({ outcome: props.decision?.proposed ?? 'applies', evidence: props.decision?.evidence ?? '' });
const form = useImansForm(decisionSchema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const outcomeItems = computed(() => OUTCOMES.map(outcome => ({ value: outcome, label: t(`huvela.agreements.outcomes.${outcome}`) })));
const command = useConfirmApplicability();

async function onSubmit() {
  if (!props.decision) return;
  const evidence = form.state.evidence.trim();
  const saved = await command.run({ decisions: [{ decisionId: props.decision.id, outcome: form.state.outcome, evidence: evidence === '' ? null : evidence }] });
  if (!saved) {
    showRefusal(form, command, Object.keys(form.state));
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
    :title="t('huvela.agreements.decide.title')"
    :form-id="form.id"
    :submit-label="t('huvela.agreements.decide.save')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.agreements.decide.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <div
        v-if="decision"
        class="flex flex-col gap-2 text-sm"
      >
        <span class="font-medium text-highlighted">{{ title }}</span>
        <span>{{ t('huvela.agreements.decide.proposed', { outcome: t(`huvela.agreements.outcomes.${decision.proposed}`) }) }}</span>
        <ul class="flex flex-col gap-1 text-muted">
          <li
            v-for="reason in decision.reasons"
            :key="reason"
          >
            {{ t(reason) }}
          </li>
        </ul>
      </div>
      <UFormField
        name="outcome"
        :label="t('huvela.agreements.decide.outcome')"
        required
      >
        <USelect
          v-model="form.state.outcome"
          class="w-full"
          :items="outcomeItems"
        />
      </UFormField>
      <UFormField
        name="evidence"
        :label="t('huvela.agreements.decide.evidence')"
        :description="t('huvela.agreements.decide.evidence_help')"
      >
        <UTextarea
          v-model="form.state.evidence"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
