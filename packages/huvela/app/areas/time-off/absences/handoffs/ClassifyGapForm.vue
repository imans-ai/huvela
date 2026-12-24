<script setup lang="ts">
/**
 * Classifies one attendance gap, in a slideover: a justified absence of a type the Legal Entity
 * offers, an unjustified absence, or "no absence", which hands the day back to time tracking.
 * Nothing is classified by a job.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useTimeFormat } from '../../../../kernel/time';
import { typeName, useAbsenceTypes } from '../../types';
import { showFailure } from '../failure';
import { type GapDecision, type GapItem, useClassifyGap } from './queries';

interface ClassifyState {
  decision: GapDecision;
  typeCode: string;
  note: string;
}

const props = defineProps<{ gap: GapItem }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const format = useTimeFormat();

const schema = z.object({
  decision: z.enum(['justified', 'unjustified', 'no_absence']),
  typeCode: z.string(),
  note: z.string().max(2000),
});

const initial = (): ClassifyState => ({ decision: 'justified', typeCode: '', note: '' });
const form = useImansForm(schema, initial());
const command = useClassifyGap();
const types = useAbsenceTypes(() => props.gap.legalEntityId, () => props.gap.date);

const decisionItems = computed(() => (['justified', 'unjustified', 'no_absence'] as const).map(value => ({ value, label: t(`huvela.time_off.handoffs.gaps.decisions.${value}`) })));
const typeItems = computed(() => (types.data?.types ?? [])
  .filter(type => type.active && type.attributes.category !== 'unjustified')
  .map(type => ({ value: type.code, label: typeName(type, locale.value, t) })));

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

async function onSubmit() {
  const saved = await command.run({
    gapKey: props.gap.key,
    relationshipId: props.gap.relationshipId,
    date: props.gap.date,
    revision: props.gap.revision,
    decision: form.state.decision,
    typeCode: form.state.decision === 'justified' ? form.state.typeCode || null : null,
    note: form.state.note.trim() || null,
  });
  if (!saved) {
    showFailure(form, command, ['decision', 'typeCode', 'note']);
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
    :title="t('huvela.time_off.handoffs.gaps.classify_title')"
    :form-id="form.id"
    :submit-label="t('huvela.time_off.handoffs.gaps.classify')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.time_off.handoffs.gaps.classify_intro', { name: gap.personName ?? '', date: format.date(gap.date) }) }}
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
        :label="t('huvela.time_off.handoffs.gaps.fields.decision')"
        required
      >
        <URadioGroup
          v-model="form.state.decision"
          :items="decisionItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.decision === 'justified'"
        name="typeCode"
        :label="t('huvela.time_off.handoffs.gaps.fields.type')"
        required
      >
        <USelect
          v-model="form.state.typeCode"
          :items="typeItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.time_off.handoffs.gaps.fields.note')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
