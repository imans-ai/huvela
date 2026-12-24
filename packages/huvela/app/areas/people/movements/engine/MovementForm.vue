<script setup lang="ts">
/**
 * The Movement form, in a slideover: the type, the effective date (an `AsOfScrubber` with ticks
 * where the relationship's facts already change) and the reason, then one step per fact group the
 * type changes (a "must" group always, a "may" group when switched on). The steps come from the
 * Movement step registry (`registerMovementStep`, id `<group>.<fact group code>`), so another area
 * adds its step without editing this form; the contract terms, which the relationship core owns
 * without a step, are this group's own section.
 *
 * Every step receives `legalEntityId`, `effectiveDate` and `personId` and edits its group's value
 * through `v-model`, starting from what is in force on the date (or the draft's value): the
 * Movement always carries absolute values, never deltas.
 *
 * Beside the form (below it on a phone) the consequence panel shows what the Movement would do and
 * updates as the fields change, through a debounced read that saves nothing: before and after per
 * fact group, what stops it (each error takes the form to its field), the country's warnings and
 * readiness, the closed periods it touches and who would decide it. The groups are filled in any
 * order; the panel is not a stepper. Under it, the panels other areas contribute for the type
 * (`registerMovementPanel`: career's readiness for a promotion), which inform and never stop the
 * Movement; other areas' server warnings arrive in the consequence panel's warnings.
 *
 * Saving proposes the Movement (a draft; also `Ctrl`/`Cmd` + `Enter`) and a clean draft is then
 * sent for approval, both through the Movement commands with their approval and audit. Opened for a
 * new Movement, to revise a draft or a stale one, or to correct an applied one (same type and date).
 */
import { useDebounceFn } from '@vueuse/core';
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useCatalogOptions } from '../../../../kernel/catalog';
import { useHuvelaQuery } from '../../../../kernel/screens';
import { movementPanelsFor, movementSteps } from '../../frames';
import ConsequencePanel from './ConsequencePanel.vue';
import type { HistorySource } from '../history/types';
import ContractTermsStep from './ContractTermsStep.vue';
import EffectiveDateField from './EffectiveDateField.vue';
import { useCorrectMovement, useMovementConsequence, useProposeMovement, useSubmitMovement } from './queries';
import {
  FORM_TYPES, type Finding, type FormType, MANAGER_TYPES, type MovementConsequence, type MovementDetail, type MovementFormMode, findingTarget, stepGroupCode,
} from './types';

interface StartGroup {
  readonly code: string;
  readonly labelKey: string;
  readonly dataClass: string;
  readonly required: boolean;
  readonly before: unknown;
}

interface MovementStart {
  readonly personId: string;
  readonly legalEntityId: string;
  readonly proposer: 'hr' | 'manager';
  readonly groups: readonly StartGroup[];
}

interface FormState {
  type: FormType;
  effectiveDate: string;
  reasonCode: string;
  correctionReason: string;
}

const CONTRACT_TERMS = 'contract_terms';
const NO_REASON = 'none';

const props = defineProps<{ mode: MovementFormMode }>();
const emit = defineEmits<{ saved: [movement: MovementDetail] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const session = useImansSession();
const formId = 'movements-engine-form';

const existing = computed<MovementDetail | null>(() => (props.mode.kind === 'new' ? null : props.mode.movement));
const relationshipId = computed(() => (props.mode.kind === 'new' ? props.mode.relationshipId : props.mode.movement.relationshipId));
const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const isFormType = (value: string): value is FormType => (FORM_TYPES as readonly string[]).includes(value);

const state = reactive<FormState>({ type: 'job_change', effectiveDate: tomorrow(), reasonCode: NO_REASON, correctionReason: '' });
/** The values by fact-group code, as the steps shape them. */
const changes = ref<Record<string, unknown>>({});
/** The "may" groups switched on. */
const included = ref<string[]>([]);
const saved = ref<MovementDetail | null>(null);
const formError = ref<string | null>(null);
/** Remounts the steps when the form opens or the type changes, so each starts from its value. */
const stepsKey = ref(0);

watch(open, (opened) => {
  if (!opened) return;
  const movement = existing.value;
  state.type = movement && isFormType(movement.type) ? movement.type : 'job_change';
  state.effectiveDate = movement?.effectiveDate ?? tomorrow();
  state.reasonCode = movement?.reasonCode ?? NO_REASON;
  state.correctionReason = '';
  changes.value = movement ? Object.fromEntries(movement.groupsView.map(group => [group.code, group.after])) : {};
  included.value = movement ? movement.groupsView.map(group => group.code) : [];
  saved.value = props.mode.kind === 'revise' ? props.mode.movement : null;
  formError.value = null;
  stepsKey.value += 1;
}, { immediate: true });

watch(() => state.type, () => {
  if (existing.value) return;
  changes.value = {};
  included.value = [];
  saved.value = null;
  stepsKey.value += 1;
});

const start = useHuvelaQuery<MovementStart>('/api/huvela/ui/people/movements/start', {
  query: () => ({ relationshipId: relationshipId.value, type: state.type, effectiveDate: state.effectiveDate }),
});

/**
 * Where the date's ticks come from: HR's view of the Person or the manager's view of the report,
 * as the start read says who proposes. Kept once known, so the field is not remounted while the
 * start read follows the date.
 */
const historySource = ref<HistorySource | null>(null);
watch(() => start.data, (data) => {
  if (!data) return;
  historySource.value = data.proposer === 'hr' ? { view: 'hr', personId: data.personId } : { view: 'team', relationshipId: relationshipId.value };
}, { immediate: true });
watch(relationshipId, () => {
  historySource.value = null;
});
/** The reader's date, for the scrubber's "Today". */
const today = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const reasons = useCatalogOptions('people.movement_reason', () => ({
  ...(start.data?.legalEntityId ? { legalEntityId: start.data.legalEntityId } : {}),
  on: state.effectiveDate,
}));
const reasonItems = computed(() => [{ value: NO_REASON, label: t('huvela.people.movements_engine.form.no_reason') }, ...reasons.options.value]);

const typeItems = computed(() => {
  const managerOnly = !session.can('huvela.movements.manage');
  return FORM_TYPES
    .filter(type => !managerOnly || (MANAGER_TYPES as readonly string[]).includes(type))
    .map(type => ({ value: type, label: t(`huvela.people.movements_engine.types.${type}`) }));
});

const steps = computed(() => new Map(movementSteps().map(step => [stepGroupCode(step.id), step])));
/** The panels other areas contribute for the type, in order. */
const panels = computed(() => movementPanelsFor(state.type));
/** The groups the form offers: a Correction only those the corrected Movement wrote. */
const groups = computed(() => {
  const all = start.data?.groups ?? [];
  const movement = existing.value;
  return props.mode.kind === 'correct' && movement ? all.filter(group => movement.groups.includes(group.code)) : all;
});
const shown = computed(() => groups.value.filter(group => group.required || included.value.includes(group.code)));
const optional = computed(() => groups.value.filter(group => !group.required));
const editable = (code: string) => code === CONTRACT_TERMS || steps.value.has(code);

/** A group the form starts showing begins from what is in force on the date. */
watch(shown, (list) => {
  const missing = list.filter(group => changes.value[group.code] === undefined && group.before !== null);
  if (missing.length === 0) return;
  changes.value = { ...changes.value, ...Object.fromEntries(missing.map(group => [group.code, group.before])) };
}, { immediate: true });

function toggle(code: string, on: boolean | 'indeterminate') {
  if (on === true) {
    if (!included.value.includes(code)) included.value = [...included.value, code];
    return;
  }
  included.value = included.value.filter(item => item !== code);
  changes.value = Object.fromEntries(Object.entries(changes.value).filter(([key]) => key !== code));
}

function setGroup(code: string, value: unknown) {
  changes.value = { ...changes.value, [code]: value };
}

const findings = computed<readonly Finding[]>(() => saved.value?.findings ?? []);
const errors = computed(() => findings.value.filter(finding => finding.severity === 'error'));

const propose = useProposeMovement();
const correct = useCorrectMovement(() => (props.mode.kind === 'correct' ? props.mode.movement.id : ''));
const submit = useSubmitMovement(() => saved.value?.id ?? '');
const pending = computed(() => propose.pending || correct.pending || submit.pending);

const payloadChanges = () => Object.fromEntries(shown.value.filter(group => editable(group.code) && changes.value[group.code] !== undefined).map(group => [group.code, changes.value[group.code]]));
const reasonCode = () => (state.reasonCode === NO_REASON ? null : state.reasonCode);

/** What every contributed panel receives, read-only: the Movement as the form holds it. */
const panelProps = computed(() => (start.data
  ? {
      relationshipId: relationshipId.value,
      personId: start.data.personId,
      legalEntityId: start.data.legalEntityId,
      type: state.type,
      effectiveDate: state.effectiveDate,
      reasonCode: reasonCode(),
      changes: payloadChanges(),
    }
  : null));

// The consequence panel: the server's reading of the form as it is, asked again (debounced) when a
// field changes. A late answer to an older question is dropped.
const consequenceRead = useMovementConsequence();
const consequence = ref<MovementConsequence | null>(null);
const consequenceError = ref<string | null>(null);
let asked = 0;

async function readConsequence() {
  if (!open.value || !start.data) return;
  const question = ++asked;
  const draft = saved.value;
  const answer = await consequenceRead.run({
    id: draft?.id ?? null,
    relationshipId: relationshipId.value,
    type: draft?.type ?? state.type,
    effectiveDate: draft && props.mode.kind === 'correct' ? draft.effectiveDate : state.effectiveDate,
    reasonCode: reasonCode(),
    changes: payloadChanges(),
  });
  if (question !== asked) return;
  consequence.value = answer ?? consequence.value;
  consequenceError.value = answer ? null : consequenceRead.message ?? null;
}

const readSoon = useDebounceFn(readConsequence, 400);

watch(
  () => [open.value, start.data, state.type, state.effectiveDate, state.reasonCode, changes.value, included.value] as const,
  () => {
    if (open.value) void readSoon();
  },
  { deep: true, immediate: true },
);

watch(open, (opened) => {
  if (opened) return;
  consequence.value = null;
  consequenceError.value = null;
});

/** Takes the form to the fact group a finding names, and focuses its first field. */
async function focusFinding(finding: Pick<Finding, 'group'>) {
  const target = findingTarget(finding);
  if (!target) return;
  await nextTick();
  const element = document.getElementById(target);
  if (!element) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  element.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  const field = element.querySelector<HTMLElement>('input, select, textarea, button, [tabindex]:not([tabindex="-1"])');
  (field ?? element).focus({ preventScroll: true });
}

/** `Ctrl` or `Cmd` + `Enter` saves, as the footer's button does. */
function onShortcut(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || pending.value) return;
  event.preventDefault();
  void onSave();
}

async function onSave() {
  formError.value = null;
  let result: MovementDetail | undefined;
  if (props.mode.kind === 'correct' && !saved.value) {
    result = await correct.run({ changes: payloadChanges(), reasonCode: reasonCode(), reason: state.correctionReason.trim() });
    if (!result) formError.value = correct.message ?? null;
  }
  else {
    const draft = saved.value;
    result = await propose.run({
      id: draft?.id ?? null,
      relationshipId: relationshipId.value,
      type: draft?.type ?? state.type,
      effectiveDate: draft && props.mode.kind === 'correct' ? draft.effectiveDate : state.effectiveDate,
      reasonCode: reasonCode(),
      changes: payloadChanges(),
    }, draft ? { expectedVersion: draft.version } : {});
    if (!result) formError.value = propose.message ?? null;
  }
  if (result) {
    saved.value = result;
    const firstError = result.findings.find(finding => finding.severity === 'error' && findingTarget(finding));
    if (firstError) await focusFinding(firstError);
    void readConsequence();
  }
}

async function onSubmit() {
  const draft = saved.value;
  if (!draft) return;
  const result = await submit.run({}, { expectedVersion: draft.version });
  if (!result) {
    formError.value = submit.message ?? null;
    return;
  }
  open.value = false;
  emit('saved', result);
}

const title = computed(() => t(`huvela.people.movements_engine.form.title_${props.mode.kind}`));
const fixedType = computed(() => props.mode.kind !== 'new');
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="formId"
    :submit-label="t('huvela.people.movements_engine.form.save')"
    :loading="pending"
    :dirty="true"
    :ui="{ content: 'max-w-5xl' }"
  >
    <template #intro>
      {{ t(`huvela.people.movements_engine.form.intro_${mode.kind}`) }}
    </template>
    <form
      :id="formId"
      class="@container"
      @submit.prevent="onSave"
      @keydown.enter="onShortcut"
    >
      <div class="grid gap-6 @3xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div class="flex min-w-0 flex-col gap-6">
          <div class="flex flex-col gap-4">
            <UFormField
              name="type"
              :label="t('huvela.people.movements_engine.fields.type')"
              required
            >
              <USelect
                v-model="state.type"
                class="w-full"
                :items="typeItems"
                :disabled="fixedType"
              />
            </UFormField>
            <UFormField
              v-if="mode.kind === 'correct' || !historySource"
              name="effectiveDate"
              :label="t('huvela.people.movements_engine.fields.effective_date')"
              :description="t('huvela.people.movements_engine.form.effective_date_help')"
              required
            >
              <UInput
                v-model="state.effectiveDate"
                type="date"
                class="w-full"
                :disabled="mode.kind === 'correct'"
              />
            </UFormField>
            <EffectiveDateField
              v-else
              v-model="state.effectiveDate"
              :relationship-id="relationshipId"
              :source="historySource"
              :today="today"
            />
            <UFormField
              name="reasonCode"
              :label="t('huvela.people.movements_engine.fields.reason')"
            >
              <USelect
                v-model="state.reasonCode"
                class="w-full"
                :items="reasonItems"
              />
            </UFormField>
            <UFormField
              v-if="mode.kind === 'correct'"
              name="reason"
              :label="t('huvela.people.movements_engine.fields.correction_reason')"
              required
            >
              <UTextarea
                v-model="state.correctionReason"
                class="w-full"
                :rows="2"
              />
            </UFormField>
          </div>

          <div
            v-if="start.status === 'error' || start.status === 'no-access'"
            role="alert"
            class="text-sm text-error"
          >
            {{ start.message ?? t('huvela.people.movements_engine.form.type_not_available') }}
          </div>

          <fieldset
            v-if="optional.length > 0"
            class="flex flex-col gap-2"
          >
            <legend class="text-sm font-medium text-highlighted">
              {{ t('huvela.people.movements_engine.form.also_change') }}
            </legend>
            <UCheckbox
              v-for="group in optional"
              :key="group.code"
              :model-value="included.includes(group.code)"
              :label="t(group.labelKey)"
              @update:model-value="toggle(group.code, $event)"
            />
          </fieldset>

          <div
            v-for="group in shown"
            :id="`movement-group-${group.code}`"
            :key="`${group.code}:${stepsKey}`"
            tabindex="-1"
            class="scroll-mt-4 rounded-md border border-default p-4"
          >
            <ContractTermsStep
              v-if="group.code === 'contract_terms' && start.data"
              :model-value="changes[group.code]"
              :legal-entity-id="start.data.legalEntityId"
              :effective-date="state.effectiveDate"
              :person-id="start.data.personId"
              @update:model-value="setGroup(group.code, $event)"
            />
            <component
              :is="steps.get(group.code)?.component"
              v-else-if="steps.has(group.code) && start.data"
              :model-value="changes[group.code]"
              :legal-entity-id="start.data.legalEntityId"
              :effective-date="state.effectiveDate"
              :person-id="start.data.personId"
              @update:model-value="setGroup(group.code, $event)"
            />
            <template v-else>
              <h3 class="font-medium text-highlighted">
                {{ t(group.labelKey) }}
              </h3>
              <p class="text-sm text-muted">
                {{ t('huvela.people.movements_engine.form.no_step') }}
              </p>
            </template>
          </div>

          <ImansFormError :message="formError" />
        </div>
        <aside class="@3xl:sticky @3xl:top-0 @3xl:self-start">
          <ConsequencePanel
            :consequence="consequence"
            :updating="consequenceRead.pending"
            :error="consequenceError"
            @focus-finding="focusFinding"
          />
          <div
            v-if="panelProps && panels.length > 0"
            class="mt-4 flex flex-col gap-4"
          >
            <component
              :is="panel.component"
              v-for="panel in panels"
              :key="panel.id"
              v-bind="panelProps ?? {}"
            />
          </div>
        </aside>
      </div>
    </form>
    <template #footer-extra>
      <UButton
        v-if="saved && saved.state === 'draft'"
        :label="t('huvela.people.movements_engine.form.submit')"
        icon="i-lucide-send"
        :disabled="errors.length > 0 || pending"
        :loading="submit.pending"
        @click="onSubmit"
      />
    </template>
  </ImansFormSlideover>
</template>
