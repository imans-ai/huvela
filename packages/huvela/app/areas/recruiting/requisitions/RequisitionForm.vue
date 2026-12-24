<script setup lang="ts">
/**
 * Asks for a hire, edits a draft or amends a requisition: where (Legal Entity, Establishment, unit),
 * what (Job, new or replacement, how many), the budget and, for a standing requisition, until when.
 * A manager is offered only the units they head or manage people in; a specialist the units of their
 * Grants. An amendment asks for its reason; the record page shows whether it goes back to approval.
 */
import { computed, ref, watch } from 'vue';
import { newIdempotencyKey } from '../configuration';
import { type RequisitionFormState, emptyForm, formOf, termsInput } from './forms';
import { useRequisitionChoices, useRequisitionCommands } from './queries';
import { PAY_PERIODS, REQUISITION_KINDS, type RequisitionDetail, type RequisitionResult } from './types';

const props = withDefaults(defineProps<{ requisition?: RequisitionDetail | null; mode?: 'draft' | 'amend' }>(), { requisition: null, mode: 'draft' });
const emit = defineEmits<{ saved: [result: RequisitionResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'recruiting-requisition-form';
const formError = ref<string | null>(null);
const form = ref<RequisitionFormState>(emptyForm());
const reason = ref('');
let idempotencyKey = newIdempotencyKey();

const choices = useRequisitionChoices();
const commands = useRequisitionCommands(() => props.requisition?.id ?? '');

watch(open, (opened) => {
  if (!opened) return;
  form.value = props.requisition ? formOf(props.requisition) : emptyForm();
  reason.value = '';
  formError.value = null;
  idempotencyKey = newIdempotencyKey();
  if (!props.requisition && choices.data?.legalEntities.length === 1) form.value.legalEntityId = choices.data.legalEntities[0]!.id;
});

watch(() => form.value.legalEntityId, (legalEntityId) => {
  const entity = choices.data?.legalEntities.find(item => item.id === legalEntityId);
  if (entity && form.value.currency === '') form.value.currency = entity.currency;
});

const forEntity = <T extends { legalEntityId: string | null }>(items: readonly T[]) => items.filter(item => item.legalEntityId === null || item.legalEntityId === form.value.legalEntityId);
const entityItems = computed(() => (choices.data?.legalEntities ?? []).map(item => ({ value: item.id, label: item.name })));
const establishmentItems = computed(() => (choices.data?.establishments ?? []).filter(item => item.legalEntityId === form.value.legalEntityId).map(item => ({ value: item.id, label: item.name })));
const unitItems = computed(() => forEntity(choices.data?.units ?? []).map(item => ({ value: item.id, label: `${'· '.repeat(item.depth)}${item.name}` })));
const jobItems = computed(() => forEntity(choices.data?.jobs ?? []).map(item => ({ value: item.id, label: item.title })));
const costCentreItems = computed(() => forEntity(choices.data?.costCentres ?? []).map(item => ({ value: item.id, label: `${item.code} · ${item.name}` })));
const kindItems = computed(() => REQUISITION_KINDS.map(value => ({ value, label: t(`huvela.recruiting.requisitions.kinds.${value}`) })));
const periodItems = computed(() => PAY_PERIODS.map(value => ({ value, label: t(`huvela.recruiting.requisitions.pay_periods.${value}`) })));
const amending = computed(() => props.mode === 'amend');

async function onSubmit() {
  const terms = termsInput(form.value);
  let saved: RequisitionResult | undefined;
  if (amending.value && props.requisition) {
    saved = await commands.amend.run({ ...terms, reason: reason.value.trim() }, { expectedVersion: props.requisition.version });
    formError.value = saved ? null : commands.amend.message ?? null;
  }
  else if (props.requisition) {
    saved = await commands.draft.run({ ...terms, id: props.requisition.id }, { expectedVersion: props.requisition.version });
    formError.value = saved ? null : commands.draft.message ?? null;
  }
  else {
    saved = await commands.draft.run(terms, { idempotencyKey });
    formError.value = saved ? null : commands.draft.message ?? null;
  }
  if (!saved) return;
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="amending ? t('huvela.recruiting.requisitions.form.amend_title') : requisition ? t('huvela.recruiting.requisitions.form.edit_title') : t('huvela.recruiting.requisitions.form.create_title')"
    :form-id="formId"
    :submit-label="amending ? t('huvela.recruiting.requisitions.form.amend') : requisition ? t('huvela.recruiting.requisitions.form.save') : t('huvela.recruiting.requisitions.form.create')"
    :loading="commands.draft.pending || commands.amend.pending"
    :dirty="true"
  >
    <template #intro>
      {{ amending ? t('huvela.recruiting.requisitions.form.amend_intro') : t('huvela.recruiting.requisitions.form.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="title"
        :label="t('huvela.recruiting.requisitions.fields.title')"
        required
      >
        <UInput
          v-model="form.title"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="legalEntityId"
        :label="t('huvela.recruiting.requisitions.fields.legal_entity')"
        required
      >
        <USelect
          v-model="form.legalEntityId"
          class="w-full"
          :items="entityItems"
        />
      </UFormField>
      <UFormField
        name="establishmentId"
        :label="t('huvela.recruiting.requisitions.fields.establishment')"
      >
        <USelect
          v-model="form.establishmentId"
          class="w-full"
          :items="establishmentItems"
          :disabled="establishmentItems.length === 0"
        />
      </UFormField>
      <UFormField
        name="unitId"
        :label="t('huvela.recruiting.requisitions.fields.unit')"
        :description="t('huvela.recruiting.requisitions.form.unit_help')"
        required
      >
        <USelect
          v-model="form.unitId"
          class="w-full"
          :items="unitItems"
        />
      </UFormField>
      <UFormField
        name="jobId"
        :label="t('huvela.recruiting.requisitions.fields.job')"
        required
      >
        <USelect
          v-model="form.jobId"
          class="w-full"
          :items="jobItems"
        />
      </UFormField>
      <UFormField
        name="kind"
        :label="t('huvela.recruiting.requisitions.fields.kind')"
      >
        <URadioGroup
          v-model="form.kind"
          :items="kindItems"
          orientation="horizontal"
        />
      </UFormField>
      <UFormField
        name="slots"
        :label="t('huvela.recruiting.requisitions.fields.slots')"
        :description="t('huvela.recruiting.requisitions.form.slots_help')"
        required
      >
        <UInput
          v-model.number="form.slots"
          type="number"
          min="1"
          max="200"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="costCentreId"
        :label="t('huvela.recruiting.requisitions.fields.cost_centre')"
      >
        <USelect
          v-model="form.costCentreId"
          class="w-full"
          :items="costCentreItems"
          :disabled="costCentreItems.length === 0"
        />
      </UFormField>
      <ImansFormSection :title="t('huvela.recruiting.requisitions.form.budget')">
        <div class="grid gap-4 @3xl:grid-cols-2">
          <UFormField
            name="budgetMin"
            :label="t('huvela.recruiting.requisitions.fields.budget_min')"
          >
            <UInput
              v-model="form.budgetMin"
              inputmode="decimal"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="budgetMax"
            :label="t('huvela.recruiting.requisitions.fields.budget_max')"
          >
            <UInput
              v-model="form.budgetMax"
              inputmode="decimal"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="currency"
            :label="t('huvela.recruiting.requisitions.fields.currency')"
          >
            <UInput
              v-model="form.currency"
              maxlength="3"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="payPeriod"
            :label="t('huvela.recruiting.requisitions.fields.pay_period')"
          >
            <USelect
              v-model="form.payPeriod"
              class="w-full"
              :items="periodItems"
            />
          </UFormField>
        </div>
      </ImansFormSection>
      <UCheckbox
        v-model="form.standing"
        :label="t('huvela.recruiting.requisitions.fields.standing')"
        :description="t('huvela.recruiting.requisitions.form.standing_help')"
      />
      <UFormField
        name="validUntil"
        :label="t('huvela.recruiting.requisitions.fields.valid_until')"
        :required="form.standing"
      >
        <UInput
          v-model="form.validUntil"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="justification"
        :label="t('huvela.recruiting.requisitions.fields.justification')"
      >
        <UTextarea
          v-model="form.justification"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        v-if="amending"
        name="reason"
        :label="t('huvela.recruiting.requisitions.fields.amendment_reason')"
        :description="t('huvela.recruiting.requisitions.form.material_help')"
        required
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
