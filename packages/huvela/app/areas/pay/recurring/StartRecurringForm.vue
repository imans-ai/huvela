<script setup lang="ts">
/**
 * Starts an operational Recurring Pay Element, in a slideover: the person, a Pay Element changed by
 * commands, where the line comes from and the decision it executes, the terms and the first day. A
 * deduction rests on an active Deduction Authorisation of the same relationship whose basis fits
 * its origin; the form offers the person's active ones and the server refuses the rest, naming the
 * field.
 */
import { computed, reactive, ref, watch } from 'vue';
import { z } from 'zod';
import { PersonPicker } from '../../people';
import { showRowFailure } from '../adjustments/failure';
import { useAuthorisations } from '../authorisations/queries';
import { usePayElements } from '../elements/queries';
import type { PayElementRow } from '../elements/types';
import { useStartRecurring } from './queries';
import RecurringTermsFields from './RecurringTermsFields.vue';
import { COMMAND_ORIGINS, type CommandOrigin, type TermsState, termsOf, termsState } from './types';

const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const command = useStartRecurring();
const elements = usePayElements(null);
const authorisations = useAuthorisations();

const NONE = 'none';
const schema = z.object({
  relationshipId: z.string().min(1),
  elementId: z.string().min(1),
  origin: z.enum(COMMAND_ORIGINS),
  from: z.string().min(1),
  authorisationId: z.string(),
  decisionRef: z.string().max(200),
  reason: z.string().max(1000),
});
const initial = () => ({ relationshipId: '', elementId: '', origin: 'manual' as CommandOrigin, from: '', authorisationId: NONE, decisionRef: '', reason: '' });
const form = useImansForm(schema, initial());
const personId = ref<string | null>(null);
const terms = reactive<TermsState>(termsState(null, 'fixed_amount'));

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  personId.value = null;
  Object.assign(terms, termsState(null, 'fixed_amount'));
});

const nameOf = (row: PayElementRow) => row.names[locale.value] ?? (row.labelKey ? t(row.labelKey) : row.code);
const offered = computed(() => (elements.data ?? []).filter(row => row.changeChannel === 'command' && row.recurrence !== 'one_off' && !row.archived));
const element = computed(() => offered.value.find(row => row.id === form.state.elementId) ?? null);
const elementItems = computed(() => offered.value.map(row => ({ value: row.id, label: nameOf(row), description: t(`huvela.pay.recurring.element_kinds.${row.kind}`) })));
const originItems = computed(() => COMMAND_ORIGINS.map(value => ({ value, label: t(`huvela.pay.recurring.origins.${value}`) })));
const deduction = computed(() => element.value?.kind === 'deduction');
const authorisationItems = computed(() => [
  { value: NONE, label: t('huvela.pay.recurring.start.no_authorisation') },
  ...(authorisations.data ?? [])
    .filter(row => row.relationshipId === form.state.relationshipId && row.state === 'active')
    .map(row => ({ value: row.id, label: row.basis ? t(`huvela.pay.authorisations.bases.${row.basis}`) : '—', description: row.reference ?? undefined })),
]);

watch(() => form.state.elementId, () => {
  const kinds = element.value?.calculationKinds ?? [];
  if (kinds.length > 0 && !kinds.includes(terms.kind)) terms.kind = kinds[0]!;
});

function onSelect(item: { relationshipId: string } | null) {
  form.state.relationshipId = item?.relationshipId ?? '';
  form.state.authorisationId = NONE;
}

async function onSubmit() {
  const saved = await command.run({
    relationshipId: form.state.relationshipId,
    elementId: form.state.elementId,
    origin: form.state.origin,
    terms: termsOf(terms),
    from: form.state.from,
    authorisationId: form.state.authorisationId === NONE ? null : form.state.authorisationId,
    decisionRef: form.state.decisionRef.trim() || null,
    reason: form.state.reason.trim() || null,
  });
  if (!saved) {
    showRowFailure(form, command, [...Object.keys(form.state), 'terms']);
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
    :title="t('huvela.pay.recurring.start.title')"
    :form-id="form.id"
    :submit-label="t('huvela.pay.recurring.start.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.pay.recurring.start.intro') }}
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
        name="relationshipId"
        :label="t('huvela.pay.recurring.fields.person')"
        required
      >
        <PersonPicker
          v-model="personId"
          :label="t('huvela.pay.recurring.fields.person')"
          @select="onSelect"
        />
      </UFormField>
      <UFormField
        name="elementId"
        :label="t('huvela.pay.recurring.fields.element')"
        :description="t('huvela.pay.recurring.start.element_help')"
        required
      >
        <USelectMenu
          v-model="form.state.elementId"
          class="w-full"
          value-key="value"
          :items="elementItems"
        />
      </UFormField>
      <UFormField
        name="origin"
        :label="t('huvela.pay.recurring.fields.origin')"
        required
      >
        <USelect
          v-model="form.state.origin"
          class="w-full"
          :items="originItems"
        />
      </UFormField>
      <UFormField
        v-if="deduction"
        name="authorisationId"
        :label="t('huvela.pay.recurring.fields.authorisation')"
        :description="t('huvela.pay.recurring.start.authorisation_help')"
        required
      >
        <USelect
          v-model="form.state.authorisationId"
          class="w-full"
          :items="authorisationItems"
        />
      </UFormField>
      <UFormField
        name="decisionRef"
        :label="t('huvela.pay.recurring.fields.decision_ref')"
        :description="t('huvela.pay.recurring.fields.decision_ref_help')"
        :required="form.state.origin !== 'manual'"
      >
        <UInput
          v-model="form.state.decisionRef"
          class="w-full"
          maxlength="200"
        />
      </UFormField>
      <RecurringTermsFields
        v-if="element"
        v-model="terms"
        :allowed="element.calculationKinds"
        name="terms"
      />
      <UFormField
        name="from"
        :label="t('huvela.pay.recurring.fields.from')"
        required
      >
        <UInput
          v-model="form.state.from"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="form.state.origin === 'manual'"
        name="reason"
        :label="t('huvela.pay.recurring.fields.reason')"
        required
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
