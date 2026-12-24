<script setup lang="ts">
/**
 * Adds a one-off entry to an open run (slideover): the person, the Pay Element, and either a typed
 * amount, a quantity, or a value from one of the closed Calculation Kinds (a fixed amount, a rate of
 * the person's monthly base pay, a quantity times a unit value). Huvela values nothing else.
 */
import { computed, reactive, watch } from 'vue';
import { z } from 'zod';
import { useHuvelaCommand } from '../../../kernel/screens';
import { type CalculationKind, usePayElements } from '../../pay';
import { PAYROLL_API } from '../runs/queries';

const props = defineProps<{ runId: string; people: readonly { relationshipId: string; personName: string }[] }>();
const emit = defineEmits<{ added: [] }>();
const open = defineModel<boolean>('open', { default: false });
const { t, locale } = useI18n();

type Mode = 'amount' | 'quantity' | 'fixed_amount' | 'rate_of_base' | 'quantity_times_unit';

interface EntryState {
  relationshipId: string;
  elementId: string;
  mode: Mode;
  amount: string;
  quantity: string;
  rate: string;
  unitValue: string;
  note: string;
}

const schema = z.object({ relationshipId: z.string().min(1), elementId: z.string().min(1), note: z.string().max(500) });
const blank = (): EntryState => ({ relationshipId: '', elementId: '', mode: 'amount', amount: '', quantity: '', rate: '', unitValue: '', note: '' });
const state = reactive<EntryState>(blank());
const elements = usePayElements(null);
const command = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', () => `${PAYROLL_API}/runs/${props.runId}/entries`);

watch(open, (opened) => {
  if (opened) Object.assign(state, blank());
});

const personItems = computed(() => props.people.map(person => ({ value: person.relationshipId, label: person.personName })));
const element = computed(() => (elements.data ?? []).find(item => item.id === state.elementId) ?? null);
const elementItems = computed(() => (elements.data ?? []).filter(item => !item.archived && item.recurrence !== 'recurring').map(item => ({
  value: item.id,
  label: item.names[locale.value] ?? (item.labelKey ? t(item.labelKey) : item.code),
})));
const modeItems = computed(() => {
  const allowed = element.value?.calculationKinds ?? [];
  const base: Mode[] = ['amount', 'quantity'];
  return [...base, ...allowed.filter((kind): kind is Exclude<CalculationKind, 'table_lookup'> => kind !== 'table_lookup')].map(value => ({ value, label: t(`huvela.payroll.entries.modes.${value}`) }));
});
const dec = (value: string) => value.trim().replace(',', '.');

async function onSubmit() {
  const body: Record<string, unknown> = { runId: props.runId, relationshipId: state.relationshipId, elementId: state.elementId, note: state.note.trim() || null };
  if (state.mode === 'amount') body.amount = dec(state.amount);
  if (state.mode === 'quantity') body.quantity = dec(state.quantity);
  if (state.mode === 'fixed_amount') body.calculation = { kind: 'fixed_amount', amount: dec(state.amount) };
  if (state.mode === 'rate_of_base') body.calculation = { kind: 'rate_of_base', rate: dec(state.rate) };
  if (state.mode === 'quantity_times_unit') {
    body.quantity = dec(state.quantity);
    body.calculation = { kind: 'quantity_times_unit', quantity: dec(state.quantity), unitValue: dec(state.unitValue) };
  }
  const added = await command.run(body);
  if (!added) return;
  open.value = false;
  emit('added');
}

const showAmount = computed(() => state.mode === 'amount' || state.mode === 'fixed_amount');
const showQuantity = computed(() => state.mode === 'quantity' || state.mode === 'quantity_times_unit');
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.payroll.entries.form.title')"
    form-id="payroll-entry"
    :submit-label="t('huvela.payroll.entries.form.submit')"
    :loading="command.pending"
    :dirty="state.elementId !== ''"
  >
    <template #intro>
      {{ t('huvela.payroll.entries.form.intro') }}
    </template>
    <UForm
      id="payroll-entry"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="relationshipId"
        :label="t('huvela.payroll.fields.person')"
        required
      >
        <USelect
          v-model="state.relationshipId"
          class="w-full"
          :items="personItems"
        />
      </UFormField>
      <UFormField
        name="elementId"
        :label="t('huvela.payroll.fields.element')"
        required
      >
        <USelect
          v-model="state.elementId"
          class="w-full"
          :items="elementItems"
        />
      </UFormField>
      <UFormField
        name="mode"
        :label="t('huvela.payroll.entries.form.mode')"
      >
        <USelect
          v-model="state.mode"
          class="w-full"
          :items="modeItems"
        />
      </UFormField>
      <UFormField
        v-if="showAmount"
        name="amount"
        :label="t('huvela.payroll.fields.amount')"
        required
      >
        <UInput
          v-model="state.amount"
          class="w-full"
          inputmode="decimal"
        />
      </UFormField>
      <UFormField
        v-if="showQuantity"
        name="quantity"
        :label="t('huvela.payroll.fields.quantity')"
        required
      >
        <UInput
          v-model="state.quantity"
          class="w-full"
          inputmode="decimal"
        />
      </UFormField>
      <UFormField
        v-if="state.mode === 'quantity_times_unit'"
        name="unitValue"
        :label="t('huvela.payroll.fields.unit_value')"
        required
      >
        <UInput
          v-model="state.unitValue"
          class="w-full"
          inputmode="decimal"
        />
      </UFormField>
      <UFormField
        v-if="state.mode === 'rate_of_base'"
        name="rate"
        :label="t('huvela.payroll.fields.rate')"
        :description="t('huvela.payroll.fields.rate_help')"
        required
      >
        <UInput
          v-model="state.rate"
          class="w-full"
          inputmode="decimal"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.payroll.fields.note')"
      >
        <UTextarea
          v-model="state.note"
          class="w-full"
          :rows="2"
          maxlength="500"
        />
      </UFormField>
      <ImansFormError :message="command.message ?? ''" />
    </UForm>
  </ImansFormSlideover>
</template>
