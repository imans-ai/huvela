<script setup lang="ts">
/**
 * Adjusts one lot, in a slideover: a signed quantity with a reason, posted only when another leave
 * administrator approves it; or, for a lot past its expiry, restores days returned to it into a new
 * lot usable until a date. The lot's figures shown are the server's; the form never computes a
 * balance.
 */
import { computed, reactive, watch } from 'vue';
import { useTimeFormat } from '../../../../kernel/time';
import { newIdempotencyKey } from '../../absences/failure';
import type { LotView } from '../types';
import { quantityText } from '../words';
import { useRequestAdjustment, useRestoreExpired } from './queries';
import type { AdjustmentResult } from './types';

const props = defineProps<{ relationshipId: string; lot: LotView; typeLabel: string; mode: 'adjustment' | 'restoration' }>();
const emit = defineEmits<{ saved: [result: AdjustmentResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.time_off_changes.adjustments.form';
const adjust = useRequestAdjustment();
const restore = useRestoreExpired();
const command = computed(() => (props.mode === 'restoration' ? restore : adjust));

interface FormState {
  quantity: string;
  effectiveOn: string;
  useBy: string;
  reason: string;
}
const state = reactive<FormState>({ quantity: '', effectiveOn: '', useBy: '', reason: '' });
let key = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  Object.assign(state, { quantity: '', effectiveOn: '', useBy: '', reason: '' });
  key = newIdempotencyKey();
});

const q = (quantity: string) => quantityText((text, named, plural) => t(text, named, plural), quantity, props.lot.unit);
const lotLine = computed(() => t(`${KEY}.lot`, {
  type: props.typeLabel,
  from: format.date(props.lot.earnFrom),
  to: format.date(props.lot.earnTo),
  balance: q(props.lot.balance),
  available: q(props.lot.available),
}));

async function onSubmit() {
  const base = { relationshipId: props.relationshipId, lotId: props.lot.id, quantity: state.quantity.trim(), reason: state.reason.trim() };
  const saved = props.mode === 'restoration'
    ? await restore.run({ ...base, useBy: state.useBy }, { idempotencyKey: key })
    : await adjust.run({ ...base, effectiveOn: state.effectiveOn || null }, { idempotencyKey: key });
  if (!saved) return;
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.${mode}.title`)"
    form-id="time-off-adjustment-form"
    :submit-label="t(`${KEY}.${mode}.submit`)"
    :loading="command.pending"
  >
    <template #intro>
      {{ t(`${KEY}.${mode}.intro`) }}
    </template>
    <UForm
      id="time-off-adjustment-form"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <p class="rounded-md border border-default p-4 text-default">
        {{ lotLine }}
      </p>
      <UFormField
        name="quantity"
        :label="t(`${KEY}.quantity`)"
        :description="t(`${KEY}.${mode}.quantity_help`)"
        required
      >
        <UInput
          v-model="state.quantity"
          inputmode="decimal"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="mode === 'adjustment'"
        name="effectiveOn"
        :label="t(`${KEY}.effective_on`)"
        :description="t(`${KEY}.effective_on_help`)"
      >
        <UInput
          v-model="state.effectiveOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-else
        name="useBy"
        :label="t(`${KEY}.use_by`)"
        required
      >
        <UInput
          v-model="state.useBy"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t(`${KEY}.reason`)"
        required
      >
        <UTextarea
          v-model="state.reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="command.message" />
    </UForm>
  </ImansFormSlideover>
</template>
