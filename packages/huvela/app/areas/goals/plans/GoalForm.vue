<script setup lang="ts">
/**
 * Drafts or edits a goal in a slideover: the cycle, whose goal it is (one of the viewer's
 * relationships, a report the opener named, or, for a Goals Steward, the Organization or a unit
 * with its Accountable), the title and description, the ambition, who sees it, and Key Results
 * whose values come from Goal Updates. A draft sends an idempotency key (one per opened form), an
 * edit the version it was opened on. A refusal lands on the fields it names, or in the strip above
 * the actions. The notice under the description asks to write about the work.
 */
import { computed, ref, watch } from 'vue';
import { UnitPicker } from '../../org';
import { PersonPicker } from '../../people';
import { type CycleView, newIdempotencyKey, placeRefusal } from '../cycles';
import {
  AMBITIONS, BOUNDS, DIRECTIONS, type DraftableRelationship, type GoalDetail, type GoalFormState, KEY_RESULT_KINDS, OFFERED_VISIBILITIES, type OwnerKind,
  definitionInput, draftInput, draftableCycles, goalFieldOf, goalSchema, goalState, newKeyResult,
} from './model';
import { useDraftGoal, useEditGoal } from './queries';

const props = withDefaults(defineProps<{
  /** The goal to edit; a new draft when `null`. */
  goal?: GoalDetail | null;
  /** The cycles a draft may go in. */
  cycles?: readonly CycleView[];
  /** The viewer's own relationships they may draft for. */
  relationships?: readonly DraftableRelationship[];
  /** A report's relationship the manager drafts for, with their name. */
  forRelationship?: { readonly relationshipId: string; readonly name: string } | null;
  /** Offers the Organization and units as owners (a Goals Steward). */
  collective?: boolean;
  /** What a new draft starts with. */
  start?: Partial<Pick<GoalFormState, 'cycleId' | 'ownerKind' | 'unitId'>>;
}>(), {
  goal: null,
  cycles: () => [],
  relationships: () => [],
  forRelationship: null,
  collective: false,
  start: () => ({}),
});
const emit = defineEmits<{ saved: [goal: GoalDetail] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => props.goal !== null);

function initial(): GoalFormState {
  const cycles = draftableCycles(props.cycles);
  const cycleId = props.start.cycleId ?? cycles[0]?.id ?? '';
  const ownerKind: OwnerKind = props.start.ownerKind ?? (props.collective && props.relationships.length === 0 && !props.forRelationship ? 'organization' : 'relationship');
  return goalState(props.goal, {
    cycleId,
    ownerKind,
    unitId: props.start.unitId ?? null,
    relationshipId: props.forRelationship?.relationshipId ?? props.relationships[0]?.relationshipId ?? '',
    visibility: ownerKind === 'relationship' ? cycles.find(cycle => cycle.id === cycleId)?.settings.personGoalVisibility ?? 'restricted' : 'organization',
  });
}

const form = useImansForm(goalSchema, initial());
const reason = ref('');
const revisionKind = ref<'change' | 'correction'>('change');
const revisionFields = computed(() => props.goal?.state === 'active' && (props.goal.cycle.phase !== 'planning' || props.goal.setBy === 'manager'));
const revisionKinds = computed(() => (['change', 'correction'] as const).map(value => ({ value, label: t(`huvela.goals.plans.lifecycle.${value}`) })));
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  reason.value = '';
  revisionKind.value = 'change';
  idempotencyKey = newIdempotencyKey();
});

const cycleItems = computed(() => draftableCycles(props.cycles).map(cycle => ({ value: cycle.id, label: cycle.name })));
const ownerItems = computed(() => {
  const items: { value: OwnerKind; label: string }[] = [];
  if (props.relationships.length > 0 || props.forRelationship) items.push({ value: 'relationship', label: props.forRelationship ? props.forRelationship.name : t('huvela.goals.plans.owner.mine') });
  if (props.collective) {
    items.push({ value: 'org_unit', label: t('huvela.goals.plans.owner.unit') });
    items.push({ value: 'organization', label: t('huvela.goals.plans.owner.organization') });
  }
  return items;
});
const relationshipItems = computed(() => props.relationships.map(item => ({ value: item.relationshipId, label: item.legalEntityName })));
const ambitionItems = computed(() => AMBITIONS.map(value => ({ value, label: t(`huvela.goals.plans.ambition.${value}`) })));
const visibilityItems = computed(() => OFFERED_VISIBILITIES.map(value => ({ value, label: t(`huvela.goals.plans.visibility.${value}`), description: t(`huvela.goals.plans.visibility.${value}_help`) })));
const kindItems = computed(() => KEY_RESULT_KINDS.map(value => ({ value, label: t(`huvela.goals.plans.kinds.${value}`) })));
const directionItems = computed(() => DIRECTIONS.map(value => ({ value, label: t(`huvela.goals.plans.directions.${value}`) })));
const boundItems = computed(() => BOUNDS.map(value => ({ value, label: t(`huvela.goals.plans.bounds.${value}`) })));
const cadenceItems = computed(() => (['weekly', 'monthly'] as const).map(value => ({ value, label: t(`huvela.goals.cycles.cadence.${value}`) })));
const measuredKind = (kind: string) => kind === 'number' || kind === 'percentage' || kind === 'currency';

function addKeyResult(): void {
  form.state.keyResults.push(newKeyResult());
}

function removeKeyResult(index: number): void {
  form.state.keyResults.splice(index, 1);
}

/** The positions of a line's milestones, for the inputs. */
const positionsOf = (items: readonly string[]) => items.map((_item, position) => position);

function setMilestone(index: number, position: number, value: string | number | null | undefined): void {
  const milestones = form.state.keyResults[index]?.milestones;
  if (milestones) milestones[position] = String(value ?? '');
}

function addMilestone(index: number): void {
  form.state.keyResults[index]?.milestones.push('');
}

function removeMilestone(index: number, position: number): void {
  form.state.keyResults[index]?.milestones.splice(position, 1);
}

function onAccountable(item: { relationshipId: string } | null): void {
  form.state.accountableRelationshipId = item?.relationshipId ?? null;
}

const draft = useDraftGoal();
const edit = useEditGoal(() => props.goal?.id ?? '');
const pending = computed(() => draft.pending || edit.pending);

async function onSubmit(): Promise<void> {
  let saved: GoalDetail | undefined;
  if (props.goal) saved = (await edit.run({
    definition: definitionInput(form.state, props.goal),
    ...(revisionFields.value ? { reason: reason.value, kind: revisionKind.value } : {}),
  }, { expectedVersion: props.goal.version }))?.goal;
  else saved = await draft.run(draftInput(form.state), { idempotencyKey });
  if (!saved) {
    const command = editing.value ? edit : draft;
    const placed = placeRefusal(command.fields, goalFieldOf);
    const message = command.message ?? '';
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, message])));
    if (placed.strip) form.formError.value = message;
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
    :title="editing ? t('huvela.goals.plans.form.edit_title') : t('huvela.goals.plans.form.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.goals.plans.form.save') : t('huvela.goals.plans.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.goals.plans.form.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <template v-if="revisionFields">
        <UFormField :label="t('huvela.goals.plans.lifecycle.revision_kind')">
          <USelect
            v-model="revisionKind"
            :items="revisionKinds"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('huvela.goals.plans.lifecycle.reason')">
          <UTextarea
            v-model="reason"
            :maxlength="1000"
            class="w-full"
          />
        </UFormField>
      </template>
      <template v-if="!editing">
        <UFormField
          name="cycleId"
          :label="t('huvela.goals.plans.fields.cycle')"
          required
        >
          <USelect
            v-model="form.state.cycleId"
            class="w-full"
            :items="cycleItems"
          />
        </UFormField>
        <UFormField
          v-if="ownerItems.length > 1"
          name="ownerKind"
          :label="t('huvela.goals.plans.fields.owner')"
          required
        >
          <USelect
            v-model="form.state.ownerKind"
            class="w-full"
            :items="ownerItems"
          />
        </UFormField>
        <UFormField
          v-if="form.state.ownerKind === 'relationship' && !forRelationship && relationshipItems.length > 1"
          name="relationshipId"
          :label="t('huvela.goals.plans.fields.relationship')"
          required
        >
          <USelect
            v-model="form.state.relationshipId"
            class="w-full"
            :items="relationshipItems"
          />
        </UFormField>
        <UFormField
          v-if="form.state.ownerKind === 'org_unit'"
          name="unitId"
          :label="t('huvela.goals.plans.fields.unit')"
          required
        >
          <UnitPicker
            v-model="form.state.unitId"
            name="unitId"
          />
        </UFormField>
        <UFormField
          v-if="form.state.ownerKind !== 'relationship'"
          name="accountableRelationshipId"
          :label="t('huvela.goals.plans.fields.accountable')"
          :description="t('huvela.goals.plans.fields.accountable_help')"
        >
          <PersonPicker
            :label="t('huvela.goals.plans.fields.accountable')"
            @select="onAccountable"
          />
        </UFormField>
      </template>
      <UFormField
        name="title"
        :label="t('huvela.goals.plans.fields.title')"
        required
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
          maxlength="200"
        />
      </UFormField>
      <UFormField
        name="description"
        :label="t('huvela.goals.plans.fields.description')"
        :description="t('huvela.goals.plans.fields.description_help')"
      >
        <UTextarea
          v-model="form.state.description"
          class="w-full"
          :rows="3"
          maxlength="4000"
        />
      </UFormField>
      <UFormField
        name="ambition"
        :label="t('huvela.goals.plans.fields.ambition')"
        :description="t('huvela.goals.plans.fields.ambition_help')"
      >
        <USelect
          v-model="form.state.ambition"
          class="w-full"
          :items="ambitionItems"
        />
      </UFormField>
      <UFormField
        v-if="!editing"
        name="visibility"
        :label="t('huvela.goals.plans.fields.visibility')"
      >
        <URadioGroup
          v-model="form.state.visibility"
          :items="visibilityItems"
        />
      </UFormField>

      <ImansSectionHeader
        :title="t('huvela.goals.plans.form.key_results')"
        :description="t('huvela.goals.plans.form.key_results_help')"
        :level="3"
      />
      <fieldset
        v-for="(line, index) in form.state.keyResults"
        :key="index"
        class="flex flex-col gap-3 rounded-md border border-default p-4"
      >
        <legend class="px-1 text-sm font-medium">
          {{ t('huvela.goals.plans.form.key_result_n', { n: index + 1 }) }}
        </legend>
        <UFormField
          :name="`keyResults.${index}.title`"
          :label="t('huvela.goals.plans.fields.key_result_title')"
          required
        >
          <UInput
            v-model="line.title"
            class="w-full"
            maxlength="200"
          />
        </UFormField>
        <UFormField :label="t('huvela.goals_indicators.source')">
          <USelect
            v-model="line.source"
            :items="(['update', 'indicator', 'goal'] as const).map((value) => ({ value, label: t(`huvela.goals_indicators.source_${value}`) }))"
          />
        </UFormField>
        <UFormField
          v-if="line.source === 'goal'"
          :label="t('huvela.goals_indicators.source_goal_id')"
        >
          <UInput v-model="line.sourceGoalId" />
        </UFormField>
        <template v-if="line.source === 'indicator'">
          <UFormField :label="t('huvela.goals_indicators.source_indicator_id')">
            <UInput v-model="line.indicatorId" />
          </UFormField>
          <UFormField :label="t('huvela.goals_indicators.binding_mode')">
            <USelect
              v-model="line.bindingMode"
              :items="(['latest', 'sum', 'average'] as const).map((value) => ({ value, label: t(`huvela.goals_indicators.mode_${value}`) }))"
            />
          </UFormField>
        </template>
        <UFormField
          v-if="line.source !== 'goal'"
          :name="`keyResults.${index}.kind`"
          :label="t('huvela.goals.plans.fields.kind')"
        >
          <USelect
            v-model="line.kind"
            class="w-full"
            :items="kindItems"
          />
        </UFormField>
        <template v-if="line.source !== 'goal' && measuredKind(line.kind)">
          <UFormField
            :name="`keyResults.${index}.direction`"
            :label="t('huvela.goals.plans.fields.direction')"
          >
            <USelect
              v-model="line.direction"
              class="w-full"
              :items="directionItems"
            />
          </UFormField>
          <UFormField
            v-if="line.kind === 'currency'"
            :name="`keyResults.${index}.currency`"
            :label="t('huvela.goals.plans.fields.currency')"
            :description="t('huvela.goals.plans.fields.currency_help')"
            required
          >
            <UInput
              v-model="line.currency"
              class="w-full"
              maxlength="3"
            />
          </UFormField>
          <UFormField
            v-if="line.kind === 'number'"
            :name="`keyResults.${index}.unitLabel`"
            :label="t('huvela.goals.plans.fields.unit_label')"
          >
            <UInput
              v-model="line.unitLabel"
              class="w-full"
              maxlength="40"
            />
          </UFormField>
          <div
            v-if="line.direction !== 'maintain'"
            class="grid grid-cols-1 gap-3 @3xl:grid-cols-2"
          >
            <UFormField
              :name="`keyResults.${index}.startValue`"
              :label="t('huvela.goals.plans.fields.start_value')"
              required
            >
              <UInput
                v-model="line.startValue"
                class="w-full"
                inputmode="decimal"
              />
            </UFormField>
            <UFormField
              :name="`keyResults.${index}.targetValue`"
              :label="t('huvela.goals.plans.fields.target_value')"
              required
            >
              <UInput
                v-model="line.targetValue"
                class="w-full"
                inputmode="decimal"
              />
            </UFormField>
          </div>
          <template v-else>
            <UFormField
              :name="`keyResults.${index}.bound`"
              :label="t('huvela.goals.plans.fields.bound')"
            >
              <USelect
                v-model="line.bound"
                class="w-full"
                :items="boundItems"
              />
            </UFormField>
            <div class="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
              <UFormField
                v-if="line.bound !== 'at_most'"
                :name="`keyResults.${index}.lowerValue`"
                :label="t('huvela.goals.plans.fields.lower_value')"
                required
              >
                <UInput
                  v-model="line.lowerValue"
                  class="w-full"
                  inputmode="decimal"
                />
              </UFormField>
              <UFormField
                v-if="line.bound !== 'at_least'"
                :name="`keyResults.${index}.upperValue`"
                :label="t('huvela.goals.plans.fields.upper_value')"
                required
              >
                <UInput
                  v-model="line.upperValue"
                  class="w-full"
                  inputmode="decimal"
                />
              </UFormField>
            </div>
            <UFormField
              :name="`keyResults.${index}.observationCadence`"
              :label="t('huvela.goals.plans.fields.observation_cadence')"
            >
              <USelect
                v-model="line.observationCadence"
                class="w-full"
                :items="cadenceItems"
              />
            </UFormField>
          </template>
        </template>
        <div
          v-if="line.kind === 'milestone'"
          class="flex flex-col gap-2"
        >
          <UFormField
            v-for="position in positionsOf(line.milestones)"
            :key="position"
            :name="`keyResults.${index}.milestones.${position}`"
            :label="t('huvela.goals.plans.fields.milestone_n', { n: position + 1 })"
          >
            <div class="flex gap-2">
              <UInput
                :model-value="line.milestones[position] ?? ''"
                class="w-full"
                maxlength="200"
                @update:model-value="(value) => setMilestone(index, position, value)"
              />
              <ImansIconButton
                icon="i-lucide-x"
                :label="t('huvela.goals.plans.form.remove_milestone', { n: position + 1 })"
                @click="removeMilestone(index, position)"
              />
            </div>
          </UFormField>
          <div>
            <UButton
              :label="t('huvela.goals.plans.form.add_milestone')"
              icon="i-lucide-plus"
              color="neutral"
              variant="outline"
              @click="addMilestone(index)"
            />
          </div>
        </div>
        <div>
          <UButton
            :label="t('huvela.goals.plans.form.remove_key_result')"
            icon="i-lucide-trash-2"
            color="neutral"
            variant="ghost"
            @click="removeKeyResult(index)"
          />
        </div>
      </fieldset>
      <div>
        <UButton
          v-if="form.state.keyResults.length < 10"
          :label="t('huvela.goals.plans.form.add_key_result')"
          icon="i-lucide-plus"
          color="neutral"
          variant="outline"
          @click="addKeyResult"
        />
      </div>
      <UAlert
        icon="i-lucide-info"
        color="neutral"
        variant="subtle"
        :description="t('huvela.goals.plans.form.notice')"
      />
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
