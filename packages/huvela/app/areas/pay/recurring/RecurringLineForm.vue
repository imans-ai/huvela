<script setup lang="ts">
/**
 * Changes the terms of an operational Recurring Pay Element from a day, or ends it from a day, in a
 * slideover. The days before keep their terms; a change that changes nothing and an end without a
 * reason are refused by the server. Lines a Movement wrote change only through a Movement, so the
 * list offers neither action for them.
 */
import { computed, reactive, watch } from 'vue';
import { z } from 'zod';
import { showRowFailure } from '../adjustments/failure';
import { usePayElements } from '../elements/queries';
import { useChangeRecurring, useEndRecurring } from './queries';
import RecurringTermsFields from './RecurringTermsFields.vue';
import { type RecurringView, type TermsState, termsOf, termsState } from './types';

const props = defineProps<{ line: RecurringView | null; mode: 'change' | 'end' }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const elements = usePayElements(null);
const change = useChangeRecurring(() => props.line?.id ?? '');
const end = useEndRecurring(() => props.line?.id ?? '');
const pending = computed(() => change.pending || end.pending);

const schema = z.object({ from: z.string().min(1), reason: z.string().max(1000) });
const form = useImansForm(schema, { from: '', reason: '' });
const terms = reactive<TermsState>(termsState(null, 'fixed_amount'));

watch(open, (opened) => {
  if (!opened) return;
  form.reset({ from: '', reason: '' });
  Object.assign(terms, termsState(props.line?.terms, props.line?.terms?.kind ?? 'fixed_amount'));
});

const allowed = computed(() => (elements.data ?? []).find(row => row.id === props.line?.elementId)?.calculationKinds ?? [terms.kind]);
const name = computed(() => {
  const line = props.line;
  if (!line) return '';
  return line.elementNames[locale.value] ?? (line.elementLabelKey ? t(line.elementLabelKey) : line.elementCode);
});

async function onSubmit() {
  const line = props.line;
  if (!line) return;
  const reason = form.state.reason.trim();
  const saved = props.mode === 'change'
    ? await change.run({ recurringId: line.id, terms: termsOf(terms), from: form.state.from, reason: reason || null }, { expectedVersion: line.version })
    : await end.run({ recurringId: line.id, from: form.state.from, reason }, { expectedVersion: line.version });
  if (!saved) {
    showRowFailure(form, props.mode === 'change' ? change : end, [...Object.keys(form.state), 'terms']);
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
    :title="mode === 'change' ? t('huvela.pay.recurring.change.title') : t('huvela.pay.recurring.end.title')"
    :form-id="form.id"
    :submit-label="mode === 'change' ? t('huvela.pay.recurring.change.submit') : t('huvela.pay.recurring.end.submit')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ mode === 'change' ? t('huvela.pay.recurring.change.intro', { name, person: line?.personName ?? '' }) : t('huvela.pay.recurring.end.intro', { name, person: line?.personName ?? '' }) }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <RecurringTermsFields
        v-if="mode === 'change'"
        v-model="terms"
        :allowed="allowed"
        name="terms"
      />
      <UFormField
        name="from"
        :label="mode === 'change' ? t('huvela.pay.recurring.fields.from') : t('huvela.pay.recurring.fields.ends_from')"
        required
      >
        <UInput
          v-model="form.state.from"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.pay.recurring.fields.reason')"
        :required="mode === 'end'"
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="3"
          maxlength="1000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
