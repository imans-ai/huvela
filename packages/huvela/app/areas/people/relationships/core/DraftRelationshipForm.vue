<script setup lang="ts">
/**
 * Drafts an Employment Relationship for a Person, in a slideover: the Legal Entity (hidden while
 * there is one), the kind, the first day, the Worker Category and contract type the serving pack
 * offers for the kind, a planned end for a fixed term, contracted hours and the work contact.
 *
 * A draft records nothing as fact: its hire Movement holds the values until it is confirmed. What
 * confirmation would refuse comes back as findings, which the Employment tab lists beside the
 * draft. Contractors and external workers are drafted by the `relationships/external` group's own
 * form, a draft entry of the Employment tab. The other fact groups a hire carries (placement; later
 * pay and schedule) come from the Movement-form steps registered in the frame
 * (`registerMovementStep`); each edits its group's value, sent in `facts`.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { HuvelaRecordsOnlyNotice } from '../../../../kernel/country';
import { StructurePicker } from '../../../../kernel/structure';
import { movementSteps } from '../../frames';
import { placeFailure } from '../../identity/persons/types';
import { useDraftOptions, useDraftRelationship } from './queries';
import { DRAFTABLE_KINDS, kindWord } from './types';

const props = defineProps<{ personId: string; today: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();

const schema = z.object({
  legalEntityId: z.string().min(1),
  kind: z.enum(DRAFTABLE_KINDS),
  start: z.string().min(10),
  category: z.string(),
  contract: z.string().min(1),
  plannedEnd: z.string(),
  weeklyHours: z.string().max(12),
  workEmail: z.string().max(254),
  workPhone: z.string().max(40),
});

type DraftableKind = (typeof DRAFTABLE_KINDS)[number];

interface DraftState {
  legalEntityId: string;
  kind: DraftableKind;
  start: string;
  category: string;
  contract: string;
  plannedEnd: string;
  weeklyHours: string;
  workEmail: string;
  workPhone: string;
}

const initial = (): DraftState => ({
  legalEntityId: '',
  kind: 'employee',
  start: props.today,
  category: '',
  contract: 'indefinite',
  plannedEnd: '',
  weeklyHours: '',
  workEmail: '',
  workPhone: '',
});

const form = useImansForm(schema, initial());
let idempotencyKey = '';

/** The registered steps of the other fact groups, their values by step id, and a key that remounts them on each opening. */
const steps = movementSteps();
const stepValues = ref<Record<string, unknown>>({});
const stepsKey = ref(0);
/** A step's fact-group code: what follows its group in `<group>.<fact group code>`. */
const factGroupOf = (stepId: string) => stepId.slice(stepId.indexOf('.') + 1);

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  stepValues.value = {};
  stepsKey.value += 1;
  idempotencyKey = `people:${globalThis.crypto.randomUUID()}`;
});

const options = useDraftOptions(() => form.state.legalEntityId);
const kindOptions = computed(() => options.data?.kinds.find(item => item.kind === form.state.kind) ?? null);
const kindItems = computed(() => DRAFTABLE_KINDS.map(kind => ({ value: kind, label: t(`huvela.people.relationships_core.kinds.${kind}`) })));
const categoryItems = computed(() => (kindOptions.value?.categories ?? []).map(category => ({ value: category.code, label: t(category.labelKey) })));
/** A contract type's select value: its type, and its pack subtype after a colon. */
const contractValue = (rule: { type: string; subtype: string | null }) => (rule.subtype ? `${rule.type}:${rule.subtype}` : rule.type);
const contractItems = computed(() => (kindOptions.value?.contractTypes ?? []).map(rule => ({ value: contractValue(rule), label: t(rule.labelKey) })));
const fixedTerm = computed(() => form.state.contract.startsWith('fixed_term'));

watch(kindOptions, (found) => {
  if (!found) return;
  if (!found.categories.some(category => category.code === form.state.category)) form.state.category = found.categories.find(category => category.default)?.code ?? '';
  if (!found.contractTypes.some(rule => contractValue(rule) === form.state.contract)) form.state.contract = found.contractTypes[0] ? contractValue(found.contractTypes[0]) : 'indefinite';
}, { immediate: true });

const draft = useDraftRelationship();

async function onSubmit() {
  const [type, subtype] = form.state.contract.split(':');
  const drafted = await draft.run({
    personId: props.personId,
    legalEntityId: form.state.legalEntityId,
    kind: form.state.kind,
    start: form.state.start,
    contractTerms: {
      category: form.state.category || null,
      contractType: type === 'fixed_term' ? 'fixed_term' : 'indefinite',
      contractSubtype: subtype ?? null,
      plannedEnd: fixedTerm.value && form.state.plannedEnd ? form.state.plannedEnd : null,
      weeklyHours: form.state.weeklyHours.trim() || null,
      fullTimeEquivalent: null,
    },
    facts: Object.fromEntries(steps.map(step => [factGroupOf(step.id), stepValues.value[step.id] ?? {}])),
    workEmail: form.state.workEmail.trim() || null,
    workPhone: form.state.workPhone.trim() || null,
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
    :title="t('huvela.people.relationships_core.draft.title')"
    :form-id="form.id"
    :submit-label="t('huvela.people.relationships_core.draft.submit')"
    :loading="draft.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.people.relationships_core.draft.intro') }}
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
        :label="t('huvela.people.relationships_core.fields.legal_entity')"
        required
      />
      <HuvelaRecordsOnlyNotice
        v-if="options.data?.recordsOnly"
        level="partial"
        :notes="['huvela.pack.generic.people.notes.relationship_records_only']"
      />
      <UFormField
        name="kind"
        :label="t('huvela.people.relationships_core.fields.kind')"
        :description="t('huvela.people.relationships_core.fields.kind_help')"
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
        :label="t(kindWord(form.state.kind, 'start'))"
        :description="t('huvela.people.relationships_core.fields.start_help')"
        required
      >
        <UInput
          v-model="form.state.start"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="categoryItems.length > 1"
        name="category"
        :label="t('huvela.people.relationships_core.fields.category')"
      >
        <USelect
          v-model="form.state.category"
          class="w-full"
          :items="categoryItems"
        />
      </UFormField>
      <UFormField
        name="contract"
        :label="t('huvela.people.relationships_core.fields.contract_type')"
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
        :label="t('huvela.people.relationships_core.fields.planned_end')"
        :description="t('huvela.people.relationships_core.fields.planned_end_help')"
        required
      >
        <UInput
          v-model="form.state.plannedEnd"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="weeklyHours"
        :label="t('huvela.people.relationships_core.fields.weekly_hours')"
        :hint="t('huvela.people.relationships_core.form.optional')"
      >
        <UInput
          v-model="form.state.weeklyHours"
          inputmode="decimal"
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
      <div class="grid gap-4 @md:grid-cols-2">
        <UFormField
          name="workEmail"
          :label="t('huvela.people.relationships_core.fields.work_email')"
          :hint="t('huvela.people.relationships_core.form.optional')"
        >
          <UInput
            v-model="form.state.workEmail"
            type="email"
            autocomplete="off"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="workPhone"
          :label="t('huvela.people.relationships_core.fields.work_phone')"
          :hint="t('huvela.people.relationships_core.form.optional')"
        >
          <UInput
            v-model="form.state.workPhone"
            type="tel"
            autocomplete="off"
            class="w-full"
          />
        </UFormField>
      </div>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
