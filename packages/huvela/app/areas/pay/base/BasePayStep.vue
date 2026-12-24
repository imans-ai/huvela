<script setup lang="ts">
/**
 * The base pay step of the Movement form (the hire's draft included): the Pay Unit, the amount in
 * the Legal Entity's currency (none for pay that is only variable), what is paid for the units that
 * need it, and the Pay Schedule (the Legal Entity's default unless another is chosen). The server
 * validates against the pack and refuses an amount below the pay floor that applies; this step only
 * shapes the input. Props and model as every Movement step.
 */
import { computed, reactive, watch } from 'vue';
import { usePaySchedules } from './queries';
import { type BasePayProposal, DEFAULT_SCHEDULE_NAME, DESCRIBED_UNITS, PAY_UNITS, type PayUnit } from './types';

const props = defineProps<{ legalEntityId: string; effectiveDate: string; personId: string }>();
const model = defineModel<BasePayProposal | undefined>();

const DEFAULT = 'default';

const { t } = useI18n();
const state = reactive<{ payUnit: PayUnit; amount: string; unitDescription: string; payScheduleId: string }>({
  payUnit: model.value?.payUnit ?? 'monthly',
  amount: model.value?.amount ?? '',
  unitDescription: model.value?.unitDescription ?? '',
  payScheduleId: model.value?.payScheduleId ?? DEFAULT,
});

const schedules = usePaySchedules(() => props.legalEntityId || null);
const unitItems = computed(() => PAY_UNITS.map(value => ({ value, label: t(`huvela.pay.base.units.${value}`) })));
const scheduleItems = computed(() => [
  { value: DEFAULT, label: t('huvela.pay.base.fields.default_schedule') },
  ...(schedules.data ?? [])
    .filter(schedule => !schedule.activeUntil)
    .map(schedule => ({ value: schedule.id, label: schedule.name === DEFAULT_SCHEDULE_NAME ? t('huvela.pay.base.schedules.default_name') : schedule.name })),
]);
const variableOnly = computed(() => state.payUnit === 'variable_only');
const described = computed(() => DESCRIBED_UNITS.includes(state.payUnit));

watch(() => props.legalEntityId, () => {
  state.payScheduleId = DEFAULT;
});
watch(state, () => {
  model.value = {
    amount: variableOnly.value ? null : state.amount.trim().replace(',', '.') || null,
    payUnit: state.payUnit,
    unitDescription: described.value ? state.unitDescription.trim() || null : null,
    payScheduleId: state.payScheduleId === DEFAULT ? null : state.payScheduleId,
  };
}, { immediate: true, deep: true });
</script>

<template>
  <fieldset class="flex flex-col gap-4">
    <legend class="mb-2 text-sm font-medium text-highlighted">
      {{ t('huvela.pay.base.group') }}
    </legend>
    <UFormField
      name="basePay.payUnit"
      :label="t('huvela.pay.base.fields.pay_unit')"
      required
    >
      <USelect
        v-model="state.payUnit"
        class="w-full"
        :items="unitItems"
      />
    </UFormField>
    <UFormField
      v-if="!variableOnly"
      name="basePay.amount"
      :label="t('huvela.pay.base.fields.amount')"
      :description="t('huvela.pay.base.fields.amount_help')"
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
      v-if="described"
      name="basePay.unitDescription"
      :label="t('huvela.pay.base.fields.unit_description')"
      :description="t('huvela.pay.base.fields.unit_description_help')"
      required
    >
      <UInput
        v-model="state.unitDescription"
        class="w-full"
        maxlength="200"
      />
    </UFormField>
    <UFormField
      v-if="scheduleItems.length > 1"
      name="basePay.payScheduleId"
      :label="t('huvela.pay.base.fields.pay_schedule')"
    >
      <USelect
        v-model="state.payScheduleId"
        class="w-full"
        :items="scheduleItems"
      />
    </UFormField>
    <p class="text-sm text-muted">
      {{ t('huvela.pay.base.fields.floor_help') }}
    </p>
  </fieldset>
</template>
