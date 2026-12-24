<script setup lang="ts">
/**
 * Creates or changes a Pay Structure in a slideover: code, name, currency (fixed once created), pay
 * basis, reference full-time hours (the pack proposes the monthly divisor and the payments in a
 * year when left empty), the Reference Pay measure, the Step enforcement and the scope: Legal
 * Entities (required), and optionally Establishments, Work Locations and Relationship Kinds. Two
 * structures that could both apply to someone without one containing the other are refused.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { useStructureChoices } from '../../../kernel/structure';
import {
  PAY_BASES, REFERENCE_MEASURES, SCOPE_KINDS, STEP_ENFORCEMENTS, type StructureRow, placeFailure, structureFormState, structureInput, structureSchema,
} from './model';

const props = withDefaults(defineProps<{
  structure?: StructureRow | null;
}>(), { structure: null });
const emit = defineEmits<{ saved: [structure: StructureRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.structure));
const choices = useStructureChoices();
const initial = () => structureFormState(props.structure, { currency: '' });
const form = useImansForm(structureSchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `compensation-structure:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

const entityItems = computed(() => (choices.data?.legalEntities ?? []).map(entity => ({ value: entity.id, label: entity.name })));
const establishmentItems = computed(() => (choices.data?.establishments ?? [])
  .filter(place => form.state.legalEntityIds.includes(place.legalEntityId))
  .map(place => ({ value: place.id, label: place.name })));
const locationItems = computed(() => (choices.data?.workLocations ?? [])
  .filter(location => location.establishmentId !== null && (form.state.establishmentIds.length === 0
    ? establishmentItems.value.some(place => place.value === location.establishmentId)
    : form.state.establishmentIds.includes(location.establishmentId)))
  .map(location => ({ value: location.id, label: location.name })));
const bases = computed(() => PAY_BASES.map(value => ({ value, label: t(`huvela.compensation.structures.bases.${value}`) })));
const measures = computed(() => REFERENCE_MEASURES.map(value => ({ value, label: t(`huvela.compensation.structures.measures.${value}`) })));
const enforcements = computed(() => STEP_ENFORCEMENTS.map(value => ({ value, label: t(`huvela.compensation.structures.enforcements.${value}`) })));
const kindItems = computed(() => SCOPE_KINDS.map(value => ({ value, label: t(`huvela.compensation.structures.kinds.${value}`) })));

const create = useHuvelaCommand<ReturnType<typeof structureInput>, StructureRow>('POST', '/api/huvela/ui/compensation/structures');
const change = useHuvelaCommand<ReturnType<typeof structureInput>, StructureRow>('PATCH', () => `/api/huvela/ui/compensation/structures/${props.structure?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const saved = editing.value
    ? await change.run(structureInput(form.state), { expectedVersion: props.structure!.version })
    : await create.run(structureInput(form.state), { idempotencyKey });
  if (!saved) {
    const placed = placeFailure(command.fields.map(field => (field.startsWith('scope.') ? field.replace('scope.', '') : field)), Object.keys(form.state));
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
    :title="editing ? t('huvela.compensation.structures.structures.edit_title', { name: structure?.name ?? '' }) : t('huvela.compensation.structures.structures.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.compensation.structures.form.save') : t('huvela.compensation.structures.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.compensation.structures.structures.intro') }}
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
        name="code"
        :label="t('huvela.compensation.structures.fields.code')"
        required
      >
        <UInput
          v-model="form.state.code"
          class="w-full"
          maxlength="32"
        />
      </UFormField>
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
        name="currency"
        :label="t('huvela.compensation.structures.structures.currency')"
        :description="t('huvela.compensation.structures.structures.currency_help')"
        required
      >
        <UInput
          v-model="form.state.currency"
          :disabled="editing"
          maxlength="3"
          class="w-full"
        />
      </UFormField>
      <ImansFormSection :title="t('huvela.compensation.structures.structures.scope')">
        <div class="flex flex-col gap-4">
          <UFormField
            name="legalEntityIds"
            :label="t('huvela.compensation.structures.structures.legal_entities')"
            required
          >
            <USelectMenu
              v-model="form.state.legalEntityIds"
              :items="entityItems"
              value-key="value"
              multiple
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="establishmentIds"
            :label="t('huvela.compensation.structures.structures.establishments')"
            :description="t('huvela.compensation.structures.structures.any_when_empty')"
          >
            <USelectMenu
              v-model="form.state.establishmentIds"
              :items="establishmentItems"
              value-key="value"
              multiple
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="workLocationIds"
            :label="t('huvela.compensation.structures.structures.work_locations')"
            :description="t('huvela.compensation.structures.structures.any_when_empty')"
          >
            <USelectMenu
              v-model="form.state.workLocationIds"
              :items="locationItems"
              value-key="value"
              multiple
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="kinds"
            :label="t('huvela.compensation.structures.structures.kinds')"
            :description="t('huvela.compensation.structures.structures.kinds_help')"
          >
            <USelectMenu
              v-model="form.state.kinds"
              :items="kindItems"
              value-key="value"
              multiple
              class="w-full"
            />
          </UFormField>
        </div>
      </ImansFormSection>
      <ImansFormSection :title="t('huvela.compensation.structures.structures.basis_section')">
        <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
          <UFormField
            name="basis"
            :label="t('huvela.compensation.structures.structures.basis')"
            required
          >
            <USelect
              v-model="form.state.basis"
              :items="bases"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="referenceWeeklyHours"
            :label="t('huvela.compensation.structures.structures.weekly_hours')"
            required
          >
            <UInput
              v-model="form.state.referenceWeeklyHours"
              inputmode="decimal"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="monthlyDivisor"
            :label="t('huvela.compensation.structures.structures.monthly_divisor')"
            :description="t('huvela.compensation.structures.structures.monthly_divisor_help')"
          >
            <UInput
              v-model="form.state.monthlyDivisor"
              inputmode="decimal"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="paymentsPerYear"
            :label="t('huvela.compensation.structures.structures.payments_per_year')"
            :description="t('huvela.compensation.structures.structures.payments_per_year_help')"
          >
            <UInput
              v-model="form.state.paymentsPerYear"
              inputmode="numeric"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="referenceMeasure"
            :label="t('huvela.compensation.structures.structures.measure')"
            :description="t('huvela.compensation.structures.structures.measure_help')"
          >
            <USelect
              v-model="form.state.referenceMeasure"
              :items="measures"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="stepEnforcement"
            :label="t('huvela.compensation.structures.structures.step_enforcement')"
            :description="t('huvela.compensation.structures.structures.step_enforcement_help')"
          >
            <USelect
              v-model="form.state.stepEnforcement"
              :items="enforcements"
              class="w-full"
            />
          </UFormField>
        </div>
      </ImansFormSection>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
