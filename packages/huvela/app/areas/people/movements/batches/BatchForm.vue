<script setup lang="ts">
/**
 * Proposes a Movement Batch from the people list's filters: the Movement type, the effective date
 * and the reason; who is in it (a worklist, the list's filters, or the people picked on the list);
 * and the values every member gets, edited with the Movement form's own steps for the groups the
 * type may change. Fields left empty keep each person's current value. Saving drafts the batch and
 * freezes who is in it; the preview then shows every row.
 */
import { computed, reactive, ref, watch } from 'vue';
import { useCatalogOptions } from '../../../../kernel/catalog';
import { movementSteps, peopleFilters, peopleWorklists } from '../../frames';
import { useProposeBatch } from './queries';
import { BATCH_MOVEMENT_TYPES, type BatchFilter, type BatchMovementType, GROUPS_OF_TYPE, commonOf, groupOfStep } from './types';

const props = withDefaults(defineProps<{ initialFilter?: BatchFilter | null }>(), { initialFilter: null });
const emit = defineEmits<{ created: [batchId: string, excluded: number] }>();
const open = defineModel<boolean>('open', { default: false });

const NO_REASON = 'none';
const NO_WORKLIST = 'all';

interface FormState {
  type: BatchMovementType;
  effectiveDate: string;
  reason: string;
  worklist: string;
  filters: Record<string, string>;
}

const { t } = useI18n();
const propose = useProposeBatch();
const formId = 'movements-batches-propose';
const formError = ref<string | null>(null);
const state = reactive<FormState>({ type: 'transfer', effectiveDate: '', reason: NO_REASON, worklist: NO_WORKLIST, filters: {} });
const common = ref<Record<string, unknown>>({});
const idempotencyKey = ref('');

watch(open, (opened) => {
  if (!opened) return;
  state.type = 'transfer';
  state.effectiveDate = '';
  state.reason = NO_REASON;
  state.worklist = props.initialFilter?.worklist ?? NO_WORKLIST;
  state.filters = { ...(props.initialFilter?.filters ?? {}) };
  common.value = {};
  formError.value = null;
  idempotencyKey.value = crypto.randomUUID();
});

const typeItems = computed(() => BATCH_MOVEMENT_TYPES.map(value => ({ value, label: t(`huvela.people.movements_batches.types.${value}`) })));
const reasons = useCatalogOptions('people.movement_reason', () => (state.effectiveDate ? { on: state.effectiveDate } : {}));
const reasonItems = computed(() => [{ value: NO_REASON, label: t('huvela.people.movements_batches.reasons.none') }, ...reasons.options.value]);
const worklists = peopleWorklists();
const filterControls = peopleFilters();
const worklistItems = computed(() => [
  { value: NO_WORKLIST, label: t('huvela.people.movements_batches.form.everyone') },
  ...worklists.map(item => ({ value: item.id, label: t(item.labelKey) })),
]);
const steps = computed(() => movementSteps().filter(step => GROUPS_OF_TYPE[state.type].includes(groupOfStep(step.id))));
const picked = computed(() => props.initialFilter?.personIds?.length ?? 0);

watch(() => state.type, () => {
  common.value = {};
});

function setFilter(id: string, value: string): void {
  state.filters = { ...state.filters, [id]: value };
}

function setGroup(code: string, value: unknown): void {
  common.value = { ...common.value, [code]: value };
}

async function onSubmit() {
  formError.value = null;
  if (!state.effectiveDate) {
    formError.value = t('huvela.people.movements_batches.form.date_required');
    return;
  }
  const filter: BatchFilter = {
    worklist: state.worklist === NO_WORKLIST ? null : state.worklist,
    filters: Object.fromEntries(Object.entries(state.filters).filter(([, value]) => value !== '')),
    personIds: props.initialFilter?.personIds ?? null,
  };
  const result = await propose.run({
    type: state.type,
    effectiveDate: state.effectiveDate,
    reasonCode: state.reason === NO_REASON ? null : state.reason,
    filter,
    common: commonOf(common.value),
  }, { idempotencyKey: idempotencyKey.value });
  if (!result) {
    formError.value = propose.message ?? null;
    return;
  }
  open.value = false;
  emit('created', result.batch.id, result.excluded.length);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.people.movements_batches.form.title')"
    :form-id="formId"
    :submit-label="t('huvela.people.movements_batches.form.submit')"
    :loading="propose.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.people.movements_batches.form.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-6"
      @submit.prevent="onSubmit"
    >
      <fieldset class="flex flex-col gap-4">
        <legend class="mb-2 text-sm font-medium text-highlighted">
          {{ t('huvela.people.movements_batches.form.what') }}
        </legend>
        <UFormField
          name="type"
          :label="t('huvela.people.movements_batches.fields.type')"
          required
        >
          <USelect
            v-model="state.type"
            class="w-full"
            :items="typeItems"
          />
        </UFormField>
        <UFormField
          name="effectiveDate"
          :label="t('huvela.people.movements_batches.fields.effective_date')"
          :description="t('huvela.people.movements_batches.form.date_help')"
          required
        >
          <UInput
            v-model="state.effectiveDate"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="reasonCode"
          :label="t('huvela.people.movements_batches.fields.reason')"
        >
          <USelect
            v-model="state.reason"
            class="w-full"
            :items="reasonItems"
          />
        </UFormField>
      </fieldset>
      <fieldset class="flex flex-col gap-4">
        <legend class="mb-2 text-sm font-medium text-highlighted">
          {{ t('huvela.people.movements_batches.form.who') }}
        </legend>
        <p class="text-sm text-muted">
          {{ picked > 0 ? t('huvela.people.movements_batches.form.picked', { count: picked }) : t('huvela.people.movements_batches.form.who_help') }}
        </p>
        <UFormField
          v-if="worklists.length > 0"
          name="worklist"
          :label="t('huvela.people.movements_batches.fields.worklist')"
        >
          <USelect
            v-model="state.worklist"
            class="w-full"
            :items="worklistItems"
          />
        </UFormField>
        <component
          :is="control.component"
          v-for="control in filterControls"
          :key="control.id"
          :model-value="state.filters[control.id] ?? ''"
          :label="t(control.labelKey)"
          @update:model-value="(value: string) => setFilter(control.id, value)"
        />
      </fieldset>
      <fieldset class="flex flex-col gap-4">
        <legend class="mb-2 text-sm font-medium text-highlighted">
          {{ t('huvela.people.movements_batches.form.values') }}
        </legend>
        <p class="text-sm text-muted">
          {{ t('huvela.people.movements_batches.form.values_help') }}
        </p>
        <component
          :is="step.component"
          v-for="step in steps"
          :key="`${state.type}:${step.id}`"
          legal-entity-id=""
          person-id=""
          :effective-date="state.effectiveDate"
          :model-value="common[groupOfStep(step.id)]"
          @update:model-value="(value: unknown) => setGroup(groupOfStep(step.id), value)"
        />
        <p
          v-if="steps.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.people.movements_batches.form.no_steps') }}
        </p>
      </fieldset>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
