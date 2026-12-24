<script setup lang="ts">
/**
 * One requirement, in a slideover. For the Organization's own requirement: the document type, the
 * conditions it applies under (each from the closed list: kind, worker category, Job, Job
 * attribute, establishment, legal entity, a nationality other than the entity's country, work
 * arrangement), when the request is opened, whether a missing document blocks the confirmation,
 * the days the person has, and, for a type the country allows only with one, the justification
 * tied to the Job. For a requirement of the country pack: only "held outside Huvela" with a reason,
 * or back in Huvela; a pack requirement cannot be removed.
 */
import { computed, ref, watch } from 'vue';
import { useStructureChoices } from '../../../../kernel/structure';
import { useOrgChoices } from '../../../org';
import { useSaveRequirement } from './queries';
import { PREDICATE_KINDS, type Policies, type Predicate, type RequirementRule, SEVERITIES, TRIGGER_KINDS, type Trigger, labelOr } from './types';

const props = defineProps<{ requirement: RequirementRule | null; policies: Policies | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

interface PredicateState {
  kind: string;
  values: string[];
  attribute: string;
  text: string;
}

interface RequirementState {
  type: string;
  predicates: PredicateState[];
  trigger: string;
  days: string;
  months: string;
  severity: string;
  dueDays: string;
  justification: string;
  active: boolean;
  heldOutside: boolean;
  reason: string;
}

/** A choice of a select or checkbox group; the value is a plain string so the form state stays `string`. */
interface SelectItem {
  readonly value: string;
  readonly label: string;
}

const KINDS = ['employee', 'intern', 'officer', 'contractor', 'external_worker'] as const;
const ARRANGEMENTS = ['on_site', 'hybrid', 'remote'] as const;
const { t } = useI18n();
const KEY = 'huvela.people.requirements_documents.requirements';
const formId = 'requirements-documents-requirement';
const save = useSaveRequirement();
const structure = useStructureChoices();
const org = useOrgChoices();
const formError = ref<string | null>(null);
const blank = (): RequirementState => ({ type: '', predicates: [], trigger: 'at_confirmation', days: '0', months: '12', severity: 'warn', dueDays: '10', justification: '', active: true, heldOutside: false, reason: '' });
const state = ref<RequirementState>(blank());

const isPack = computed(() => props.requirement?.source === 'pack');

function predicateState(predicate: Predicate): PredicateState {
  if (predicate.kind === 'foreign_national') return { kind: predicate.kind, values: [], attribute: '', text: '' };
  if (predicate.kind === 'job_attribute') return { kind: predicate.kind, values: [], attribute: predicate.attribute, text: predicate.values.join(', ') };
  if (predicate.kind === 'worker_category') return { kind: predicate.kind, values: [], attribute: '', text: predicate.values.join(', ') };
  return { kind: predicate.kind, values: [...predicate.values], attribute: '', text: '' };
}

watch(open, (opened) => {
  if (!opened) return;
  formError.value = null;
  const requirement = props.requirement;
  if (!requirement) {
    state.value = blank();
    return;
  }
  const trigger = requirement.trigger;
  state.value = {
    type: requirement.type,
    predicates: requirement.predicates.map(predicateState),
    trigger: trigger.kind,
    days: 'days' in trigger ? String(trigger.days) : '0',
    months: 'months' in trigger ? String(trigger.months) : '12',
    severity: requirement.severity,
    dueDays: String(requirement.dueDays),
    justification: requirement.justification ?? '',
    active: requirement.active,
    heldOutside: requirement.heldOutside !== null,
    reason: requirement.heldOutside?.reason ?? '',
  };
});

const typeName = (type: string, labelKey: string | null) => labelOr(key => t(key), labelKey ?? `huvela.documents.types.${type}`, type);
const types = computed((): SelectItem[] => (props.policies?.policies ?? []).filter(policy => policy.restriction !== 'forbidden').map(policy => ({ value: policy.type, label: typeName(policy.type, policy.labelKey) })));
const needsJustification = computed(() => props.policies?.policies.find(policy => policy.type === state.value.type)?.restriction === 'needs_justification');
const kindsOfPredicate = computed((): SelectItem[] => PREDICATE_KINDS.map(value => ({ value, label: t(`${KEY}.predicates.${value}`) })));
const triggers = computed((): SelectItem[] => TRIGGER_KINDS.map(value => ({ value, label: t(`${KEY}.triggers.${value}`) })));
const severities = computed((): SelectItem[] => SEVERITIES.map(value => ({ value, label: t(`${KEY}.severities.${value}`) })));
const title = computed(() => (props.requirement ? typeName(props.requirement.type, null) : t(`${KEY}.new`)));

function choicesOf(kind: string): SelectItem[] {
  switch (kind) {
    case 'relationship_kind':
      return KINDS.map(value => ({ value, label: t(`huvela.people.relationships_core.kinds.${value}`) }));
    case 'work_arrangement':
      return ARRANGEMENTS.map(value => ({ value, label: t(`huvela.people.relationships_placement.arrangements.${value}`) }));
    case 'legal_entity':
      return (structure.data?.legalEntities ?? []).map(item => ({ value: item.id, label: item.name }));
    case 'establishment':
      return (structure.data?.establishments ?? []).map(item => ({ value: item.id, label: item.name }));
    case 'job':
      return (org.data?.jobs ?? []).map(job => ({ value: job.id, label: `${job.title} · ${job.code}` }));
    default:
      return [];
  }
}

const usesText = (kind: string) => kind === 'worker_category' || kind === 'job_attribute';
const usesChoices = (kind: string) => !usesText(kind) && kind !== 'foreign_national';

function addPredicate() {
  const taken = new Set(state.value.predicates.map(item => item.kind));
  const kind = PREDICATE_KINDS.find(item => !taken.has(item) || item === 'job_attribute') ?? 'job_attribute';
  state.value.predicates.push({ kind, values: [], attribute: '', text: '' });
}

const removePredicate = (index: number) => state.value.predicates.splice(index, 1);
const words = (text: string) => text.split(',').map(item => item.trim()).filter(Boolean);

function predicateOf(item: PredicateState): Predicate {
  switch (item.kind) {
    case 'foreign_national':
      return { kind: 'foreign_national' };
    case 'job_attribute':
      return { kind: 'job_attribute', attribute: item.attribute.trim(), values: words(item.text) };
    case 'worker_category':
      return { kind: 'worker_category', values: words(item.text) };
    case 'relationship_kind':
      return { kind: 'relationship_kind', values: item.values };
    case 'job':
      return { kind: 'job', values: item.values };
    case 'establishment':
      return { kind: 'establishment', values: item.values };
    case 'work_arrangement':
      return { kind: 'work_arrangement', values: item.values };
    default:
      return { kind: 'legal_entity', values: item.values };
  }
}

function triggerOf(): Trigger {
  const days = Number(state.value.days || 0);
  if (state.value.trigger === 'before_start') return { kind: 'before_start', days };
  if (state.value.trigger === 'before_expiry') return { kind: 'before_expiry', days };
  if (state.value.trigger === 'every_months') return { kind: 'every_months', months: Number(state.value.months || 0) };
  return { kind: 'at_confirmation' };
}

async function onSubmit() {
  const requirement = props.requirement;
  let saved: unknown;
  if (requirement && requirement.source === 'pack') {
    saved = await save.run(
      { source: 'pack', packKey: requirement.packKey ?? '', heldOutsideReason: state.value.heldOutside ? state.value.reason.trim() || null : null },
      { expectedVersion: requirement.rowVersion ?? 0 },
    );
  }
  else {
    saved = await save.run({
      source: 'organization',
      id: requirement?.rowId ?? null,
      type: state.value.type,
      predicates: state.value.predicates.map(predicateOf),
      trigger: triggerOf(),
      severity: state.value.severity === 'block' ? 'block' : 'warn',
      dueDays: Number(state.value.dueDays || 0),
      justification: state.value.justification.trim() || null,
      active: state.value.active,
    }, { expectedVersion: requirement?.rowVersion ?? 0 });
  }
  if (!saved) {
    formError.value = save.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="formId"
    :submit-label="t(`${KEY}.save`)"
    :loading="save.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(isPack ? `${KEY}.pack_intro` : `${KEY}.form_intro`) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <template v-if="isPack">
        <UFormField name="heldOutside">
          <USwitch
            v-model="state.heldOutside"
            :label="t(`${KEY}.fields.held_outside`)"
          />
        </UFormField>
        <UFormField
          v-if="state.heldOutside"
          name="heldOutsideReason"
          :label="t(`${KEY}.fields.held_outside_reason`)"
          :description="t(`${KEY}.fields.held_outside_reason_help`)"
          required
        >
          <UTextarea
            v-model="state.reason"
            class="w-full"
            :rows="3"
          />
        </UFormField>
      </template>
      <template v-else>
        <UFormField
          name="type"
          :label="t(`${KEY}.fields.type`)"
          required
        >
          <USelect
            v-model="state.type"
            :items="types"
            class="w-full"
          />
        </UFormField>
        <fieldset class="flex flex-col gap-3">
          <legend class="text-sm font-medium text-highlighted">
            {{ t(`${KEY}.fields.predicates`) }}
          </legend>
          <p class="text-sm text-muted">
            {{ t(`${KEY}.fields.predicates_help`) }}
          </p>
          <div
            v-for="(item, index) in state.predicates"
            :key="index"
            class="flex flex-col gap-3 rounded-md border border-default p-4"
          >
            <div class="flex items-end gap-2">
              <UFormField
                :name="`predicates.${index}.kind`"
                :label="t(`${KEY}.fields.predicate_kind`)"
                class="flex-1"
              >
                <USelect
                  v-model="item.kind"
                  :items="kindsOfPredicate"
                  class="w-full"
                />
              </UFormField>
              <ImansIconButton
                icon="i-lucide-trash-2"
                :label="t(`${KEY}.remove_predicate`)"
                @click="removePredicate(index)"
              />
            </div>
            <UFormField
              v-if="item.kind === 'job_attribute'"
              :name="`predicates.${index}.attribute`"
              :label="t(`${KEY}.fields.attribute`)"
            >
              <UInput
                v-model="item.attribute"
                class="w-full"
                autocomplete="off"
                spellcheck="false"
              />
            </UFormField>
            <UFormField
              v-if="usesText(item.kind)"
              :name="`predicates.${index}.values`"
              :label="t(`${KEY}.fields.codes`)"
              :description="t(`${KEY}.fields.codes_help`)"
            >
              <UInput
                v-model="item.text"
                class="w-full"
                autocomplete="off"
                spellcheck="false"
              />
            </UFormField>
            <UFormField
              v-else-if="usesChoices(item.kind)"
              :name="`predicates.${index}.values`"
              :label="t(`${KEY}.fields.values`)"
            >
              <UCheckboxGroup
                v-model="item.values"
                :items="choicesOf(item.kind)"
              />
            </UFormField>
          </div>
          <div>
            <UButton
              :label="t(`${KEY}.add_predicate`)"
              icon="i-lucide-plus"
              color="neutral"
              variant="outline"
              @click="addPredicate"
            />
          </div>
        </fieldset>
        <UFormField
          name="trigger"
          :label="t(`${KEY}.fields.trigger`)"
          required
        >
          <USelect
            v-model="state.trigger"
            :items="triggers"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="state.trigger === 'before_start' || state.trigger === 'before_expiry'"
          name="trigger.days"
          :label="t(`${KEY}.fields.days`)"
        >
          <UInput
            v-model="state.days"
            type="number"
            min="0"
            max="365"
            class="w-full @3xl:w-40"
          />
        </UFormField>
        <UFormField
          v-if="state.trigger === 'every_months'"
          name="trigger.months"
          :label="t(`${KEY}.fields.months`)"
        >
          <UInput
            v-model="state.months"
            type="number"
            min="1"
            max="120"
            class="w-full @3xl:w-40"
          />
        </UFormField>
        <UFormField
          name="severity"
          :label="t(`${KEY}.fields.severity`)"
          required
        >
          <USelect
            v-model="state.severity"
            :items="severities"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="dueDays"
          :label="t(`${KEY}.fields.due_days`)"
          required
        >
          <UInput
            v-model="state.dueDays"
            type="number"
            min="0"
            max="365"
            class="w-full @3xl:w-40"
          />
        </UFormField>
        <UFormField
          v-if="needsJustification"
          name="justification"
          :label="t(`${KEY}.fields.justification`)"
          :description="t(`${KEY}.fields.justification_help`)"
          required
        >
          <UTextarea
            v-model="state.justification"
            class="w-full"
            :rows="3"
          />
        </UFormField>
        <UFormField
          v-if="requirement"
          name="active"
        >
          <USwitch
            v-model="state.active"
            :label="t(`${KEY}.fields.active`)"
          />
        </UFormField>
      </template>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
