<script setup lang="ts">
/**
 * The terms of a Recurring Pay Element by Calculation Kind: a fixed amount, a percentage of base
 * pay, a quantity times a unit value, or a table the pack resolves. Only the kinds the Pay Element
 * allows are offered; the server values and checks them.
 */
import { computed } from 'vue';
import type { CalculationKind } from '../elements/types';
import type { TermsState } from './types';

const props = defineProps<{
  /** The Calculation Kinds the element allows. */
  allowed: readonly CalculationKind[];
  /** The path of the terms in the form, for the server's field errors (`terms`, `elements.0.terms`). */
  name: string;
}>();
const state = defineModel<TermsState>({ required: true });

const { t } = useI18n();
const kindItems = computed(() => props.allowed.map(value => ({ value, label: t(`huvela.pay.recurring.kinds.${value}`) })));
</script>

<template>
  <div class="flex flex-col gap-4">
    <UFormField
      v-if="allowed.length > 1"
      :name="`${name}.kind`"
      :label="t('huvela.pay.recurring.fields.kind')"
      required
    >
      <USelect
        v-model="state.kind"
        class="w-full"
        :items="kindItems"
      />
    </UFormField>
    <UFormField
      v-if="state.kind === 'fixed_amount'"
      :name="`${name}.amount`"
      :label="t('huvela.pay.recurring.fields.amount')"
      :description="t('huvela.pay.recurring.fields.amount_help')"
      required
    >
      <UInput
        v-model="state.amount"
        class="w-full"
        inputmode="decimal"
        autocomplete="off"
      />
    </UFormField>
    <UFormField
      v-else-if="state.kind === 'rate_of_base'"
      :name="`${name}.rate`"
      :label="t('huvela.pay.recurring.fields.percent')"
      :description="t('huvela.pay.recurring.fields.percent_help')"
      required
    >
      <UInput
        v-model="state.percent"
        class="w-full"
        inputmode="decimal"
        autocomplete="off"
      />
    </UFormField>
    <div
      v-else-if="state.kind === 'quantity_times_unit'"
      class="grid gap-4 @md:grid-cols-2"
    >
      <UFormField
        :name="`${name}.quantity`"
        :label="t('huvela.pay.recurring.fields.quantity')"
        required
      >
        <UInput
          v-model="state.quantity"
          class="w-full"
          inputmode="decimal"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        :name="`${name}.unitValue`"
        :label="t('huvela.pay.recurring.fields.unit_value')"
        required
      >
        <UInput
          v-model="state.unitValue"
          class="w-full"
          inputmode="decimal"
          autocomplete="off"
        />
      </UFormField>
    </div>
    <UFormField
      v-else
      :name="`${name}.parameter`"
      :label="t('huvela.pay.recurring.fields.parameter')"
      :description="t('huvela.pay.recurring.fields.parameter_help')"
      required
    >
      <UInput
        v-model="state.parameter"
        class="w-full"
        autocomplete="off"
      />
    </UFormField>
  </div>
</template>
