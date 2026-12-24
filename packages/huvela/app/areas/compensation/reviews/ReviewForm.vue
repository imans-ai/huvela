<script setup lang="ts">
/**
 * The set-up of a draft Compensation Review: its name and dates, the Legal Entities in scope, the
 * components, the eligibility (kinds, a unit with its descendants, a hiring cut-off, a minimum
 * tenure), the signal source, the funding of the pools as a percent of eligible pay, what happens
 * over budget, a one-cell guideline (a richer saved matrix is kept as it is) and the planning
 * hierarchy: budget units, each with the unit it plans and its planner. Creates the draft or
 * revises it with the version it was opened on. Launching is a separate action.
 */
import { computed, ref, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { useLegalEntities } from '../../../kernel/structure';
import { UnitPicker } from '../../org';
import { PersonPicker } from '../../people';
import {
  type BudgetUnitDraft, COMPONENTS, ELIGIBLE_KINDS, FUNDING_METHODS, MATRIX_MODES, OVER_BUDGET_MODES, type ReviewDetail, type ReviewFormState, SIGNAL_SOURCES, formStateOf,
  reviewFormSchema, reviewInputOf,
} from './model';

const props = defineProps<{ review: ReviewDetail | null }>();
const emit = defineEmits<{ saved: [id: string] }>();

const { t } = useI18n();
const entities = useLegalEntities();

const today = new Date().toISOString().slice(0, 10);
const blank = (): ReviewFormState => ({
  name: '',
  periodFrom: `${today.slice(0, 4)}-01-01`,
  periodTo: `${today.slice(0, 4)}-12-31`,
  effectiveDate: today,
  releaseDate: today,
  legalEntityIds: [],
  components: ['merit'],
  kinds: ['employee'],
  unitIds: [],
  hiredOnOrBefore: '',
  minimumTenureMonths: '',
  signalSource: 'none',
  fundingPercent: '3',
  fundingMethod: 'percent_of_eligible_pay',
  awardRunIds: '',
  overBudget: 'require_exception_stage',
  matrixMode: 'reference',
  guidelineMin: '',
  guidelineTarget: '',
  guidelineMax: '',
});

const form = useImansForm(reviewFormSchema, props.review ? formStateOf(props.review) : blank());
const units = ref<BudgetUnitDraft[]>([]);
const eligibleUnit = ref<string | null>(null);

function load(review: ReviewDetail | null) {
  form.reset(review ? formStateOf(review) : blank());
  units.value = review
    ? review.budgetUnits.map(unit => ({ id: unit.id, parentId: unit.parentId, name: unit.name, unitId: unit.unitId, plannerPersonId: unit.plannerPersonId }))
    : [{ id: crypto.randomUUID(), parentId: null, name: '', unitId: null, plannerPersonId: null }];
  eligibleUnit.value = review?.eligibility.unitIds[0] ?? null;
}

watch(() => props.review, review => load(review), { immediate: true });
watch(eligibleUnit, (unit) => {
  form.state.unitIds = unit ? [unit] : [];
});

const entityItems = computed(() => (entities.data ?? []).map(entity => ({ value: entity.id, label: entity.tradeName ?? entity.legalName })));
const componentItems = computed(() => COMPONENTS.map(value => ({ value, label: t(`huvela.compensation.reviews.components.${value}`) })));
const kindItems = computed(() => ELIGIBLE_KINDS.map(value => ({ value, label: t(`huvela.compensation.reviews.kinds.${value}`) })));
const signalItems = computed(() => SIGNAL_SOURCES.map(value => ({ value, label: t(`huvela.compensation.reviews.signal_sources.${value}`) })));
const fundingItems = computed(() => FUNDING_METHODS.filter(value => value !== 'amount' || props.review?.funding.method === 'amount')
  .map(value => ({ value, label: t(`huvela.compensation.reviews.funding_methods.${value}`) })));
const overBudgetItems = computed(() => OVER_BUDGET_MODES.map(value => ({ value, label: t(`huvela.compensation.reviews.over_budget.${value}`) })));
const modeItems = computed(() => MATRIX_MODES.map(value => ({ value, label: t(`huvela.compensation.reviews.matrix_modes.${value}`) })));
const parentItems = (unit: BudgetUnitDraft) => [
  { value: NO_PARENT, label: t('huvela.compensation.reviews.form.no_parent') },
  ...units.value.filter(other => other.id !== unit.id).map(other => ({ value: other.id, label: other.name || t('huvela.compensation.reviews.form.unnamed_unit') })),
];

/** A select item cannot hold an empty value: "no parent" has a code of its own. */
const NO_PARENT = 'none';

function setParent(unit: BudgetUnitDraft, value: unknown) {
  unit.parentId = typeof value === 'string' && value !== NO_PARENT ? value : null;
}

function addUnit() {
  units.value.push({ id: crypto.randomUUID(), parentId: units.value[0]?.id ?? null, name: '', unitId: null, plannerPersonId: null });
}

function removeUnit(id: string) {
  units.value = units.value.filter(unit => unit.id !== id).map(unit => (unit.parentId === id ? { ...unit, parentId: null } : unit));
}

const create = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', () => '/api/huvela/ui/compensation/reviews');
const update = useHuvelaCommand<Record<string, unknown>, { id: string }>('PATCH', () => `/api/huvela/ui/compensation/reviews/${props.review?.id ?? ''}`);
const pending = computed(() => create.pending || update.pending);
const idempotencyKey = crypto.randomUUID();

async function onSubmit() {
  const input = reviewInputOf(form.state, units.value, props.review);
  if (!input) {
    form.formError.value = t('huvela.compensation.reviews.form.units_incomplete');
    return;
  }
  const saved = props.review
    ? await update.run(input, { expectedVersion: props.review.version })
    : await create.run(input, { idempotencyKey });
  if (!saved) {
    form.formError.value = (props.review ? update.message : create.message) ?? '';
    return;
  }
  form.markSaved();
  emit('saved', saved.id);
}
</script>

<template>
  <UForm
    :id="form.id"
    :ref="form.id"
    :schema="form.schema"
    :state="form.state"
    class="flex flex-col gap-8"
    @submit="onSubmit"
  >
    <ImansFormSection :title="t('huvela.compensation.reviews.form.what')">
      <div class="grid gap-4 @3xl:grid-cols-2">
        <UFormField
          name="name"
          :label="t('huvela.compensation.reviews.form.name')"
          required
          class="@3xl:col-span-2"
        >
          <UInput
            v-model="form.state.name"
            class="w-full"
            maxlength="200"
          />
        </UFormField>
        <UFormField
          name="periodFrom"
          :label="t('huvela.compensation.reviews.form.period_from')"
          required
        >
          <UInput
            v-model="form.state.periodFrom"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="periodTo"
          :label="t('huvela.compensation.reviews.form.period_to')"
          required
        >
          <UInput
            v-model="form.state.periodTo"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="effectiveDate"
          :label="t('huvela.compensation.reviews.form.effective_date')"
          :description="t('huvela.compensation.reviews.form.effective_date_help')"
          required
        >
          <UInput
            v-model="form.state.effectiveDate"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="releaseDate"
          :label="t('huvela.compensation.reviews.form.release_date')"
          :description="t('huvela.compensation.reviews.form.release_date_help')"
          required
        >
          <UInput
            v-model="form.state.releaseDate"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="legalEntityIds"
          :label="t('huvela.compensation.reviews.form.legal_entities')"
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
          name="components"
          :label="t('huvela.compensation.reviews.form.components')"
          required
        >
          <USelectMenu
            v-model="form.state.components"
            :items="componentItems"
            value-key="value"
            multiple
            class="w-full"
          />
        </UFormField>
      </div>
    </ImansFormSection>

    <ImansFormSection :title="t('huvela.compensation.reviews.form.who')">
      <div class="grid gap-4 @3xl:grid-cols-2">
        <UFormField
          name="kinds"
          :label="t('huvela.compensation.reviews.form.kinds')"
          required
        >
          <USelectMenu
            v-model="form.state.kinds"
            :items="kindItems"
            value-key="value"
            multiple
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="unitIds"
          :label="t('huvela.compensation.reviews.form.unit')"
          :description="t('huvela.compensation.reviews.form.unit_help')"
        >
          <UnitPicker
            v-model="eligibleUnit"
            name="unitIds"
            clearable
          />
        </UFormField>
        <UFormField
          name="hiredOnOrBefore"
          :label="t('huvela.compensation.reviews.form.hired_on_or_before')"
        >
          <UInput
            v-model="form.state.hiredOnOrBefore"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="minimumTenureMonths"
          :label="t('huvela.compensation.reviews.form.minimum_tenure')"
        >
          <UInput
            v-model="form.state.minimumTenureMonths"
            inputmode="numeric"
            class="w-full"
          />
        </UFormField>
      </div>
    </ImansFormSection>

    <ImansFormSection :title="t('huvela.compensation.reviews.form.guidance')">
      <div class="grid gap-4 @3xl:grid-cols-3">
        <UFormField
          name="signalSource"
          :label="t('huvela.compensation.reviews.form.signal_source')"
        >
          <USelect
            v-model="form.state.signalSource"
            :items="signalItems"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="matrixMode"
          :label="t('huvela.compensation.reviews.form.matrix_mode')"
        >
          <USelect
            v-model="form.state.matrixMode"
            :items="modeItems"
            class="w-full"
          />
        </UFormField>
        <span />
        <UFormField
          name="guidelineMin"
          :label="t('huvela.compensation.reviews.form.guideline_min')"
        >
          <UInput
            v-model="form.state.guidelineMin"
            inputmode="decimal"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="guidelineTarget"
          :label="t('huvela.compensation.reviews.form.guideline_target')"
        >
          <UInput
            v-model="form.state.guidelineTarget"
            inputmode="decimal"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="guidelineMax"
          :label="t('huvela.compensation.reviews.form.guideline_max')"
        >
          <UInput
            v-model="form.state.guidelineMax"
            inputmode="decimal"
            class="w-full"
          />
        </UFormField>
      </div>
    </ImansFormSection>

    <ImansFormSection :title="t('huvela.compensation.reviews.form.budget')">
      <div class="grid gap-4 @3xl:grid-cols-2">
        <UFormField
          name="fundingMethod"
          :label="t('huvela.compensation.reviews.features.funding')"
        >
          <USelect
            v-model="form.state.fundingMethod"
            :items="fundingItems"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="form.state.fundingMethod === 'percent_of_eligible_pay'"
          name="fundingPercent"
          :label="t('huvela.compensation.reviews.form.funding_percent')"
          :description="t('huvela.compensation.reviews.form.funding_percent_help')"
          required
        >
          <UInput
            v-model="form.state.fundingPercent"
            inputmode="decimal"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="awardRunIds"
          :label="t('huvela.compensation.reviews.features.award_runs')"
          :description="t('huvela.compensation.reviews.features.award_runs_help')"
        >
          <UInput
            v-model="form.state.awardRunIds"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="overBudget"
          :label="t('huvela.compensation.reviews.form.over_budget')"
        >
          <USelect
            v-model="form.state.overBudget"
            :items="overBudgetItems"
            class="w-full"
          />
        </UFormField>
      </div>
    </ImansFormSection>

    <ImansFormSection
      :title="t('huvela.compensation.reviews.form.planners')"
      :description="t('huvela.compensation.reviews.form.planners_help')"
    >
      <ul class="flex flex-col gap-4">
        <li
          v-for="unit in units"
          :key="unit.id"
          class="grid gap-3 rounded-md border border-default p-4 @3xl:grid-cols-2"
        >
          <UFormField :label="t('huvela.compensation.reviews.form.unit_name')">
            <UInput
              v-model="unit.name"
              class="w-full"
              maxlength="200"
            />
          </UFormField>
          <UFormField :label="t('huvela.compensation.reviews.form.unit_parent')">
            <USelect
              :model-value="unit.parentId ?? NO_PARENT"
              :items="parentItems(unit)"
              class="w-full"
              @update:model-value="(value: unknown) => setParent(unit, value)"
            />
          </UFormField>
          <UFormField :label="t('huvela.compensation.reviews.form.unit_planned')">
            <UnitPicker
              v-model="unit.unitId"
              :name="`unit-${unit.id}`"
              clearable
            />
          </UFormField>
          <UFormField :label="t('huvela.compensation.reviews.form.unit_planner')">
            <PersonPicker
              v-model="unit.plannerPersonId"
              :label="t('huvela.compensation.reviews.form.unit_planner')"
            />
          </UFormField>
          <UButton
            class="self-start"
            :label="t('huvela.compensation.reviews.form.remove_unit')"
            color="neutral"
            variant="ghost"
            :disabled="units.length === 1"
            @click="removeUnit(unit.id)"
          />
        </li>
      </ul>
      <UButton
        class="mt-4 self-start"
        :label="t('huvela.compensation.reviews.form.add_unit')"
        icon="i-lucide-plus"
        color="neutral"
        variant="outline"
        @click="addUnit"
      />
    </ImansFormSection>

    <ImansFormError :message="form.formError.value" />
    <div class="flex justify-end">
      <UButton
        type="submit"
        :label="review ? t('huvela.compensation.reviews.form.save') : t('huvela.compensation.reviews.form.create')"
        :loading="pending"
      />
    </div>
  </UForm>
</template>
