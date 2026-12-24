<script setup lang="ts">
/**
 * Records or changes a Pay Plan: the job-and-salary plan's name, the instrument that adopted it
 * (an internal rule, or a Collective Agreement clause), the adoption date, the promotion criteria,
 * the structures it covers and whether employees may read it. It is evidence and is shown as such.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { type PayPlanRow, type StructureRow, payPlanFormState, payPlanInput, payPlanSchema, placeFailure } from './model';

const props = withDefaults(defineProps<{
  plan?: PayPlanRow | null;
  structures: readonly StructureRow[];
  today: string;
}>(), { plan: null });
const emit = defineEmits<{ saved: [plan: PayPlanRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.plan));
const initial = () => payPlanFormState(props.plan, { today: props.today });
const form = useImansForm(payPlanSchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `compensation-pay-plan:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

const instruments = computed(() => (['internal_rule', 'collective_agreement'] as const).map(value => ({ value, label: t(`huvela.compensation.structures.pay_plans.instruments.${value}`) })));
const criteria = computed(() => (['merit', 'seniority', 'both', 'either'] as const).map(value => ({ value, label: t(`huvela.compensation.structures.pay_plans.criteria.${value}`) })));
const structureItems = computed(() => props.structures.map(structure => ({ value: structure.id, label: `${structure.code} · ${structure.name}` })));

const create = useHuvelaCommand<ReturnType<typeof payPlanInput>, PayPlanRow>('POST', '/api/huvela/ui/compensation/pay-plans');
const change = useHuvelaCommand<ReturnType<typeof payPlanInput>, PayPlanRow>('PATCH', () => `/api/huvela/ui/compensation/pay-plans/${props.plan?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const saved = editing.value
    ? await change.run(payPlanInput(form.state), { expectedVersion: props.plan!.version })
    : await create.run(payPlanInput(form.state), { idempotencyKey });
  if (!saved) {
    const placed = placeFailure(command.fields, Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, command.message ?? ''])));
    if (placed.strip) form.formError.value = command.message ?? '';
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
    :title="editing ? t('huvela.compensation.structures.pay_plans.edit_title', { name: plan?.name ?? '' }) : t('huvela.compensation.structures.pay_plans.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.compensation.structures.form.save') : t('huvela.compensation.structures.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.compensation.structures.pay_plans.intro') }}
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
        name="name"
        :label="t('huvela.compensation.structures.fields.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="instrument"
        :label="t('huvela.compensation.structures.pay_plans.instrument')"
        required
      >
        <USelect
          v-model="form.state.instrument"
          :items="instruments"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="form.state.instrument === 'collective_agreement'"
        name="agreementClauseId"
        :label="t('huvela.compensation.structures.pay_plans.clause')"
        :description="t('huvela.compensation.structures.pay_plans.clause_help')"
        required
      >
        <UInput
          v-model="form.state.agreementClauseId"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="adoptedOn"
        :label="t('huvela.compensation.structures.pay_plans.adopted_on')"
        required
      >
        <UInput
          v-model="form.state.adoptedOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="promotionCriteria"
        :label="t('huvela.compensation.structures.pay_plans.promotion_criteria')"
        required
      >
        <USelect
          v-model="form.state.promotionCriteria"
          :items="criteria"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="structureIds"
        :label="t('huvela.compensation.structures.pay_plans.structures')"
      >
        <USelectMenu
          v-model="form.state.structureIds"
          :items="structureItems"
          value-key="value"
          multiple
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="visibleToEmployees"
        :description="t('huvela.compensation.structures.pay_plans.visible_help')"
      >
        <USwitch
          v-model="form.state.visibleToEmployees"
          :label="t('huvela.compensation.structures.pay_plans.visible')"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.compensation.structures.pay_plans.note')"
        :hint="t('huvela.compensation.structures.fields.optional')"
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
