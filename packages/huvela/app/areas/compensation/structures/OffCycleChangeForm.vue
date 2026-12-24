<script setup lang="ts">
/**
 * Proposes or revises an Off-cycle Pay Change in a slideover: the new base pay (absolute, in the
 * person's Pay Unit), the effective date, the reason and the justification. Saving keeps a draft
 * reviewed against the range; the page sends it to its route. A worklist row opens it for its
 * person, the list of changes for a draft.
 */
import { computed, watch } from 'vue';
import { useCatalogOptions } from '../../../kernel/catalog';
import { useHuvelaCommand } from '../../../kernel/screens';
import { NONE, type OffCycleChangeView, offCycleFormState, offCycleInput, offCycleSchema, placeFailure } from './model';

const props = withDefaults(defineProps<{
  /** The person the change is for; with `change`, its own. */
  subject: { readonly relationshipId: string; readonly legalEntityId: string; readonly name: string };
  change?: OffCycleChangeView | null;
  /** The pay to start from, when the caller knows it. */
  amount?: string;
  today: string;
}>(), { change: null, amount: '' });
const emit = defineEmits<{ saved: [change: OffCycleChangeView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => props.change !== null);
const initial = () => offCycleFormState(props.change, { amount: props.amount, effectiveDate: props.today });
const form = useImansForm(offCycleSchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `compensation-off-cycle:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

const reasons = useCatalogOptions('people.movement_reason', () => ({ legalEntityId: props.subject.legalEntityId, on: form.state.effectiveDate }));
const reasonItems = computed(() => [{ value: NONE, label: t('huvela.compensation.structures.off_cycle.no_reason') }, ...reasons.options.value]);

type Input = ReturnType<typeof offCycleInput>;
const create = useHuvelaCommand<Input, OffCycleChangeView>('POST', '/api/huvela/ui/compensation/pay-changes');
const revise = useHuvelaCommand<Input, OffCycleChangeView>('PATCH', () => `/api/huvela/ui/compensation/pay-changes/${props.change?.id ?? ''}`);
const pending = computed(() => create.pending || revise.pending);

async function onSubmit() {
  const command = editing.value ? revise : create;
  const input = offCycleInput(form.state, { relationshipId: props.subject.relationshipId, change: props.change });
  const saved = props.change
    ? await revise.run(input, { expectedVersion: props.change.version })
    : await create.run(input, { idempotencyKey });
  if (!saved) {
    const fields = command.fields.map(field => (field.startsWith('basePay') ? 'amount' : field));
    const placed = placeFailure(fields, Object.keys(form.state));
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
    :title="editing ? t('huvela.compensation.structures.off_cycle.edit_title', { name: subject.name }) : t('huvela.compensation.structures.off_cycle.create_title', { name: subject.name })"
    :form-id="form.id"
    :submit-label="t('huvela.compensation.structures.off_cycle.save_draft')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.compensation.structures.off_cycle.intro') }}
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
        name="amount"
        :label="t('huvela.compensation.structures.off_cycle.amount')"
        :description="t('huvela.compensation.structures.off_cycle.amount_help')"
        required
      >
        <UInput
          v-model="form.state.amount"
          class="w-full"
          inputmode="decimal"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        name="effectiveDate"
        :label="t('huvela.compensation.structures.off_cycle.effective_date')"
        required
      >
        <UInput
          v-model="form.state.effectiveDate"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="reasonCode"
        :label="t('huvela.compensation.structures.off_cycle.reason')"
      >
        <USelect
          v-model="form.state.reasonCode"
          class="w-full"
          :items="reasonItems"
        />
      </UFormField>
      <UFormField
        name="justification"
        :label="t('huvela.compensation.structures.off_cycle.justification')"
        :description="t('huvela.compensation.structures.off_cycle.justification_help')"
        required
      >
        <UTextarea
          v-model="form.state.justification"
          class="w-full"
          :rows="4"
          maxlength="2000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
