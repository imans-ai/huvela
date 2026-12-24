<script setup lang="ts">
import { watch } from 'vue';
import { z } from 'zod';
import { useHuvelaCommand } from '../../../kernel/screens';
import type { BudgetUnitView, PoolView } from './model';

const props = defineProps<{ pool: PoolView; units: readonly BudgetUnitView[] }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();
const key = 'huvela.compensation.reviews.features';
const amount = z.string().regex(/^\d{1,15}(\.\d{1,2})?$/);
const schema = z.object({ holdback: amount, amounts: z.array(amount), reason: z.string().trim().min(1).max(500) });
const childPool = (unit: BudgetUnitView) => unit.pools.find(pool => pool.currency === props.pool.currency);
const initial = () => ({ holdback: props.pool.holdback ?? '0.00', amounts: props.units.map(unit => childPool(unit)?.meter.authorised ?? '0.00'), reason: '' });
const form = useImansForm(schema, initial());
watch(open, (show) => {
  if (show) form.reset(initial());
}, { immediate: true });
const command = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => `/api/huvela/ui/compensation/review-pools/${props.pool.id}/split`);
async function save() {
  const children = props.units.flatMap((unit, index) => {
    const current = childPool(unit);
    const authorised = form.state.amounts[index];
    return authorised === undefined || authorised === (current?.meter.authorised ?? '0.00') ? [] : [{ budgetUnitId: unit.id, authorised, expectedVersion: current?.version ?? null }];
  });
  const result = await command.run({ holdback: form.state.holdback, children, reason: form.state.reason }, { expectedVersion: props.pool.version });
  if (!result) {
    form.formError.value = command.message ?? '';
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
    :title="t(`${key}.split_currency`, { currency: pool.currency })"
    :form-id="form.id"
    :submit-label="t(`${key}.split_save`)"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${key}.split_help`, { amount: pool.meter.authorised, currency: pool.currency }) }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UFormField
        name="holdback"
        :label="t(`${key}.holdback`)"
        required
      >
        <UInput
          v-model="form.state.holdback"
          inputmode="decimal"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-for="(unit, index) in units"
        :key="unit.id"
        :name="`amounts.${index}`"
        :label="unit.name"
        required
      >
        <UInput
          v-model="form.state.amounts[index]"
          inputmode="decimal"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.compensation.reviews.actions.reason')"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
