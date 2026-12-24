<script setup lang="ts">
/**
 * Records a contractor or an external worker for a Person, in a slideover (a draft entry of the
 * Employment tab): the engaging Legal Entity (hidden while there is one), the kind, the first day,
 * the External Party (required for an external worker: its agency or provider; a contractor's own
 * company when there is one), the Contract Coordinator, the term and the service description.
 *
 * It drafts through the core group's route, so the guardrails apply on the server: no Reporting
 * Line, no Registration Number, the External Party and the coordinator checked. The placement
 * comes from the Movement-form steps of the frame, except the Reporting Line, which these kinds
 * never have; the Assignment is optional and sent only when filled. The copy follows the kind and
 * never speaks of hiring.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { HuvelaRecordsOnlyNotice } from '../../../../kernel/country';
import { StructurePicker } from '../../../../kernel/structure';
import { movementSteps } from '../../frames';
import { placeFailure } from '../../identity/persons/types';
import { useDraftOptions } from '../core/queries';
import CoordinatorPicker from './CoordinatorPicker.vue';
import ExternalPartyPicker from './ExternalPartyPicker.vue';
import { useDraftEngagement } from './queries';
import { NON_EMPLOYEE_KINDS, type NonEmployeeKind, ROLES_FOR_KIND } from './types';

const props = defineProps<{ personId: string; today: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();

const schema = z.object({
  legalEntityId: z.string().min(1),
  kind: z.enum(NON_EMPLOYEE_KINDS),
  start: z.string().min(10),
  externalPartyId: z.string(),
  coordinatorRelationshipId: z.string().min(1),
  contract: z.string().min(1),
  plannedEnd: z.string(),
  serviceDescription: z.string().max(2000),
  workEmail: z.string().max(254),
});

interface EngagementState {
  legalEntityId: string;
  kind: NonEmployeeKind;
  start: string;
  externalPartyId: string;
  coordinatorRelationshipId: string;
  contract: string;
  plannedEnd: string;
  serviceDescription: string;
  workEmail: string;
}

const initial = (): EngagementState => ({
  legalEntityId: '',
  kind: 'external_worker',
  start: props.today,
  externalPartyId: '',
  coordinatorRelationshipId: '',
  contract: 'indefinite',
  plannedEnd: '',
  serviceDescription: '',
  workEmail: '',
});

const form = useImansForm(schema, initial());
let idempotencyKey = '';

/** A step's fact-group code: what follows its group in `<group>.<fact group code>`. */
const factGroupOf = (stepId: string) => stepId.slice(stepId.indexOf('.') + 1);
/** The groups a contractor or an external worker never carries, and those they may leave out. */
const REFUSED_GROUPS: readonly string[] = ['reporting_line'];
const OPTIONAL_GROUPS: readonly string[] = ['assignment'];
const steps = movementSteps().filter(step => !REFUSED_GROUPS.includes(factGroupOf(step.id)));
const stepValues = ref<Record<string, unknown>>({});
const stepsKey = ref(0);

/** Whether a step's value holds nothing: no field with a value. */
function blank(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value !== 'object') return value === '';
  return Object.values(value as Record<string, unknown>).every(item => item === null || item === undefined || item === '');
}

/** The placement values to send, by fact group, leaving out an optional group left blank. */
function factsOf(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const step of steps) {
    const group = factGroupOf(step.id);
    const value = stepValues.value[step.id];
    if (OPTIONAL_GROUPS.includes(group) && blank(value)) continue;
    out[group] = value ?? {};
  }
  return out;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  stepValues.value = {};
  stepsKey.value += 1;
  idempotencyKey = `people:${globalThis.crypto.randomUUID()}`;
});

const options = useDraftOptions(() => form.state.legalEntityId);
const kindOptions = computed(() => options.data?.kinds.find(item => item.kind === form.state.kind) ?? null);
const kindItems = computed(() => NON_EMPLOYEE_KINDS.map(kind => ({ value: kind, label: t(`huvela.people.relationships_core.kinds.${kind}`) })));
/** A contract type's select value: its type, and its pack subtype after a colon. */
const contractValue = (rule: { type: string; subtype: string | null }) => (rule.subtype ? `${rule.type}:${rule.subtype}` : rule.type);
const contractItems = computed(() => (kindOptions.value?.contractTypes ?? []).map(rule => ({ value: contractValue(rule), label: t(rule.labelKey) })));
const fixedTerm = computed(() => form.state.contract.startsWith('fixed_term'));
const partyRequired = computed(() => form.state.kind === 'external_worker');

watch(kindOptions, (found) => {
  if (!found) return;
  if (!found.contractTypes.some(rule => contractValue(rule) === form.state.contract)) form.state.contract = found.contractTypes[0] ? contractValue(found.contractTypes[0]) : 'indefinite';
}, { immediate: true });

watch(() => form.state.kind, () => {
  form.state.externalPartyId = '';
});
watch(() => form.state.legalEntityId, () => {
  form.state.coordinatorRelationshipId = '';
});

const draft = useDraftEngagement();

async function onSubmit() {
  const [type, subtype] = form.state.contract.split(':');
  const drafted = await draft.run({
    personId: props.personId,
    legalEntityId: form.state.legalEntityId,
    kind: form.state.kind,
    start: form.state.start,
    contractTerms: {
      contractType: type === 'fixed_term' ? 'fixed_term' : 'indefinite',
      contractSubtype: subtype ?? null,
      plannedEnd: fixedTerm.value && form.state.plannedEnd ? form.state.plannedEnd : null,
      externalPartyId: form.state.externalPartyId || null,
      coordinatorRelationshipId: form.state.coordinatorRelationshipId || null,
      serviceDescription: form.state.serviceDescription.trim() || null,
    },
    facts: factsOf(),
    workEmail: form.state.workEmail.trim() || null,
  }, { idempotencyKey });
  if (!drafted) {
    const fields = draft.fields.map(field => field.replace(/^contractTerms\./, ''));
    const placed = placeFailure(fields, Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, draft.message ?? ''])));
    if (placed.strip) form.formError.value = draft.message ?? '';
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
    :title="t('huvela.people.relationships_external.draft.title')"
    :form-id="form.id"
    :submit-label="t('huvela.people.relationships_external.draft.submit')"
    :loading="draft.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.people.relationships_external.draft.intro') }}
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
        v-model="form.state.legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.people.relationships_external.draft.legal_entity')"
        required
      />
      <HuvelaRecordsOnlyNotice
        v-if="options.data?.recordsOnly"
        level="partial"
        :notes="['huvela.pack.generic.people.notes.relationship_records_only']"
      />
      <UFormField
        name="kind"
        :label="t('huvela.people.relationships_external.draft.kind')"
        :description="t(`huvela.people.relationships_external.draft.kind_help.${form.state.kind}`)"
        required
      >
        <USelect
          v-model="form.state.kind"
          class="w-full"
          :items="kindItems"
        />
      </UFormField>
      <UFormField
        name="start"
        :label="t('huvela.people.relationships_external.draft.start')"
        required
      >
        <UInput
          v-model="form.state.start"
          type="date"
          class="w-full"
        />
      </UFormField>
      <ExternalPartyPicker
        v-model="form.state.externalPartyId"
        name="externalPartyId"
        :label="t('huvela.people.relationships_external.draft.external_party')"
        :description="t(`huvela.people.relationships_external.draft.external_party_help.${form.state.kind}`)"
        :roles="ROLES_FOR_KIND[form.state.kind]"
        :required="partyRequired"
      />
      <CoordinatorPicker
        v-model="form.state.coordinatorRelationshipId"
        name="coordinatorRelationshipId"
        :label="t('huvela.people.relationships_external.draft.coordinator')"
        :legal-entity-id="form.state.legalEntityId"
      />
      <UFormField
        name="contract"
        :label="t('huvela.people.relationships_external.draft.contract_type')"
        required
      >
        <USelect
          v-model="form.state.contract"
          class="w-full"
          :items="contractItems"
        />
      </UFormField>
      <UFormField
        v-if="fixedTerm"
        name="plannedEnd"
        :label="t('huvela.people.relationships_external.draft.planned_end')"
        required
      >
        <UInput
          v-model="form.state.plannedEnd"
          type="date"
          class="w-full"
        />
      </UFormField>
      <component
        :is="step.component"
        v-for="step in steps"
        :key="`${step.id}:${stepsKey}`"
        v-model="stepValues[step.id]"
        :legal-entity-id="form.state.legalEntityId"
        :effective-date="form.state.start"
        :person-id="props.personId"
      />
      <UFormField
        name="serviceDescription"
        :label="t('huvela.people.relationships_external.draft.service')"
        :description="t('huvela.people.relationships_external.draft.service_help')"
      >
        <UTextarea
          v-model="form.state.serviceDescription"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        name="workEmail"
        :label="t('huvela.people.relationships_core.fields.work_email')"
        :hint="t('huvela.people.relationships_external.parties.form.optional')"
      >
        <UInput
          v-model="form.state.workEmail"
          type="email"
          autocomplete="off"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
