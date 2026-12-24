<script setup lang="ts">
/**
 * Drafts a relationship that follows an ended one, in a slideover: a rehire (the same Person comes
 * back, with a new Registration Number), a conversion (an intern becomes an employee in the same
 * Legal Entity) or a succession (another employer takes over). The Legal Entity, kind and first day
 * default from the predecessor and the option chosen; the contract and the other fact groups are
 * entered as for any draft (the Movement-form steps of the frame). Nothing is copied from the old
 * relationship. Seniority (recognised service) is optional; left empty, the option's default
 * applies. The draft is then confirmed on the Employment tab like any draft.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { StructurePicker } from '../../../../kernel/structure';
import { movementSteps } from '../../frames';
import { placeFailure } from '../../identity/persons/types';
import { useDraftOptions } from '../core/queries';
import { DRAFTABLE_KINDS, kindWord } from '../core/types';
import { useDraftSuccessor } from './queries';
import { type ChainChapter, SUCCESSOR_FORM_KINDS, type SuccessorFormKind } from './types';

const props = defineProps<{ predecessor: ChainChapter | null; personId: string; today: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.people.relationships_chains';

type DraftableKind = (typeof DRAFTABLE_KINDS)[number];

const schema = z.object({
  successionKind: z.enum(SUCCESSOR_FORM_KINDS),
  legalEntityId: z.string().min(1),
  kind: z.enum(DRAFTABLE_KINDS),
  start: z.string().min(10),
  category: z.string(),
  contract: z.string().min(1),
  plannedEnd: z.string(),
  weeklyHours: z.string().max(12),
  recognisedServiceFrom: z.string(),
  workEmail: z.string().max(254),
});

interface SuccessorState {
  successionKind: SuccessorFormKind;
  legalEntityId: string;
  kind: DraftableKind;
  start: string;
  category: string;
  contract: string;
  plannedEnd: string;
  weeklyHours: string;
  recognisedServiceFrom: string;
  workEmail: string;
}

const isDraftable = (kind: string): kind is DraftableKind => (DRAFTABLE_KINDS as readonly string[]).includes(kind);

/** The day after the predecessor's last day, the default first day of a conversion or succession. */
function dayAfter(date: string | null): string {
  if (!date) return props.today;
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

const initial = (): SuccessorState => ({
  successionKind: 'rehire',
  legalEntityId: props.predecessor?.legalEntity.id ?? '',
  kind: props.predecessor && isDraftable(props.predecessor.kind) ? props.predecessor.kind : 'employee',
  start: props.today,
  category: '',
  contract: 'indefinite',
  plannedEnd: '',
  weeklyHours: '',
  recognisedServiceFrom: '',
  workEmail: '',
});

const form = useImansForm(schema, initial());
let idempotencyKey = '';

const steps = movementSteps();
const stepValues = ref<Record<string, unknown>>({});
const stepsKey = ref(0);
const factGroupOf = (stepId: string) => stepId.slice(stepId.indexOf('.') + 1);

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  stepValues.value = {};
  stepsKey.value += 1;
  idempotencyKey = `people:${globalThis.crypto.randomUUID()}`;
});

watch(() => form.state.successionKind, (kind) => {
  const predecessor = props.predecessor;
  if (!predecessor) return;
  if (kind === 'conversion') {
    form.state.legalEntityId = predecessor.legalEntity.id;
    form.state.kind = predecessor.kind === 'intern' ? 'employee' : form.state.kind;
  }
  form.state.start = kind === 'rehire' ? props.today : dayAfter(predecessor.end);
});

const options = useDraftOptions(() => form.state.legalEntityId);
const kindOptions = computed(() => options.data?.kinds.find(item => item.kind === form.state.kind) ?? null);
const successionItems = computed(() => SUCCESSOR_FORM_KINDS.map(kind => ({ value: kind, label: t(`${KEY}.succession.${kind}`) })));
const kindItems = computed(() => DRAFTABLE_KINDS.map(kind => ({ value: kind, label: t(`huvela.people.relationships_core.kinds.${kind}`) })));
const categoryItems = computed(() => (kindOptions.value?.categories ?? []).map(category => ({ value: category.code, label: t(category.labelKey) })));
const contractValue = (rule: { type: string; subtype: string | null }) => (rule.subtype ? `${rule.type}:${rule.subtype}` : rule.type);
const contractItems = computed(() => (kindOptions.value?.contractTypes ?? []).map(rule => ({ value: contractValue(rule), label: t(rule.labelKey) })));
const fixedTerm = computed(() => form.state.contract.startsWith('fixed_term'));

watch(kindOptions, (found) => {
  if (!found) return;
  if (!found.categories.some(category => category.code === form.state.category)) form.state.category = found.categories.find(category => category.default)?.code ?? '';
  if (!found.contractTypes.some(rule => contractValue(rule) === form.state.contract)) form.state.contract = found.contractTypes[0] ? contractValue(found.contractTypes[0]) : 'indefinite';
}, { immediate: true });

const draft = useDraftSuccessor();

async function onSubmit() {
  const predecessor = props.predecessor;
  if (!predecessor) return;
  const [type, subtype] = form.state.contract.split(':');
  const drafted = await draft.run({
    predecessorRelationshipId: predecessor.relationshipId,
    externalPredecessor: null,
    personId: props.personId,
    successionKind: form.state.successionKind,
    legalEntityId: form.state.legalEntityId,
    kind: form.state.kind,
    start: form.state.start,
    contractTerms: {
      category: form.state.category || null,
      contractType: type === 'fixed_term' ? 'fixed_term' : 'indefinite',
      contractSubtype: subtype ?? null,
      plannedEnd: fixedTerm.value && form.state.plannedEnd ? form.state.plannedEnd : null,
      weeklyHours: form.state.weeklyHours.trim() || null,
    },
    facts: Object.fromEntries(steps.map(step => [factGroupOf(step.id), stepValues.value[step.id] ?? {}])),
    ...(form.state.recognisedServiceFrom ? { recognisedServiceFrom: form.state.recognisedServiceFrom } : {}),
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
    :title="t(`${KEY}.forms.successor.title`)"
    :form-id="form.id"
    :submit-label="t(`${KEY}.forms.successor.submit`)"
    :loading="draft.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.forms.successor.intro`) }}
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
        name="successionKind"
        :label="t(`${KEY}.fields.succession_kind`)"
        :description="t(`${KEY}.succession_help.${form.state.successionKind}`)"
        required
      >
        <USelect
          v-model="form.state.successionKind"
          class="w-full"
          :items="successionItems"
        />
      </UFormField>
      <StructurePicker
        v-if="form.state.successionKind !== 'conversion'"
        v-model="form.state.legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.people.relationships_core.fields.legal_entity')"
        required
      />
      <UFormField
        name="kind"
        :label="t('huvela.people.relationships_core.fields.kind')"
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
        :hint="t(`${KEY}.form.optional`)"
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
      <UFormField
        name="recognisedServiceFrom"
        :label="t(`${KEY}.fields.recognised_service_from`)"
        :description="t(`${KEY}.fields.recognised_service_help`)"
        :hint="t(`${KEY}.form.optional`)"
      >
        <UInput
          v-model="form.state.recognisedServiceFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="workEmail"
        :label="t('huvela.people.relationships_core.fields.work_email')"
        :hint="t(`${KEY}.form.optional`)"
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
