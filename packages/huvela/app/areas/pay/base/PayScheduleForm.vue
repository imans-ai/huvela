<script setup lang="ts">
/**
 * Creates or edits a Pay Schedule in a slideover (Pay settings): its Legal Entity (fixed once
 * created), name, frequency (the pack may allow only monthly), when the period's pay is due, how
 * many days before the period ends inputs close, and whether it is the Legal Entity's default.
 * Follows the screens' form pattern: an idempotency key per opened create, the version for an edit.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { type ScheduleState, scheduleInput, scheduleSchema, scheduleState } from './forms';
import { PAYMENT_RULES, type PayScheduleInput, type PayScheduleRow, SCHEDULE_FREQUENCIES } from './types';

const props = withDefaults(defineProps<{ schedule?: PayScheduleRow | null; today: string }>(), { schedule: null });
const emit = defineEmits<{ saved: [schedule: PayScheduleRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => props.schedule !== null);
const form = useImansForm(scheduleSchema, scheduleState(props.schedule, { legalEntityId: '', today: props.today }));
let idempotencyKey = '';

watch(open, (opened) => {
  if (!opened) return;
  form.reset(scheduleState(props.schedule, { legalEntityId: '', today: props.today }));
  idempotencyKey = `pay:${globalThis.crypto.randomUUID()}`;
});

const frequencyItems = computed(() => SCHEDULE_FREQUENCIES.map(value => ({ value, label: t(`huvela.pay.base.frequencies.${value}`) })));
const ruleItems = computed(() => PAYMENT_RULES.map(value => ({ value, label: t(`huvela.pay.base.payment_rules.${value}`) })));

const create = useHuvelaCommand<PayScheduleInput, PayScheduleRow>('POST', '/api/huvela/ui/pay/schedules');
const change = useHuvelaCommand<PayScheduleInput, PayScheduleRow>('PATCH', () => `/api/huvela/ui/pay/schedules/${props.schedule?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const body = scheduleInput(form.state as ScheduleState);
  const saved = editing.value
    ? await change.run(body, { expectedVersion: props.schedule!.version })
    : await create.run(body, { idempotencyKey });
  if (!saved) {
    const known = command.fields.filter(field => field in form.state);
    if (known.length > 0) form.setServerErrors(Object.fromEntries(known.map(field => [field, command.message ?? ''])));
    else form.formError.value = command.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="editing ? t('huvela.pay.base.schedules.form.edit_title') : t('huvela.pay.base.schedules.form.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.pay.base.schedules.form.save') : t('huvela.pay.base.schedules.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.pay.base.schedules.form.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <StructurePicker
        v-if="!editing"
        v-model="form.state.legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.pay.base.fields.legal_entity')"
        required
      />
      <UFormField
        name="name"
        :label="t('huvela.pay.base.schedules.fields.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
          maxlength="80"
        />
      </UFormField>
      <UFormField
        name="frequency"
        :label="t('huvela.pay.base.schedules.fields.frequency')"
        :description="t('huvela.pay.base.schedules.fields.frequency_help')"
        required
      >
        <USelect
          v-model="form.state.frequency"
          class="w-full"
          :items="frequencyItems"
        />
      </UFormField>
      <UFormField
        name="paymentRule"
        :label="t('huvela.pay.base.schedules.fields.payment_rule')"
        required
      >
        <USelect
          v-model="form.state.paymentRule"
          class="w-full"
          :items="ruleItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.paymentRule !== 'period_end'"
        name="paymentOffset"
        :label="t(form.state.paymentRule === 'day_of_next_month' ? 'huvela.pay.base.schedules.fields.payment_day' : 'huvela.pay.base.schedules.fields.payment_days_after')"
        required
      >
        <UInputNumber
          v-model="form.state.paymentOffset"
          class="w-full"
          :min="0"
          :max="31"
        />
      </UFormField>
      <UFormField
        name="cutOffDays"
        :label="t('huvela.pay.base.schedules.fields.cut_off_days')"
        :description="t('huvela.pay.base.schedules.fields.cut_off_days_help')"
        required
      >
        <UInputNumber
          v-model="form.state.cutOffDays"
          class="w-full"
          :min="0"
          :max="31"
        />
      </UFormField>
      <UFormField
        name="activeFrom"
        :label="t('huvela.pay.base.schedules.fields.active_from')"
        required
      >
        <UInput
          v-model="form.state.activeFrom"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        name="isDefault"
        :description="t('huvela.pay.base.schedules.fields.is_default_help')"
      >
        <USwitch
          v-model="form.state.isDefault"
          :label="t('huvela.pay.base.schedules.fields.is_default')"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
