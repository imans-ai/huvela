<script setup lang="ts">
/**
 * The side form of the route flow editor: edits one part of the draft route, the variant (name,
 * priority, when it applies, retired), one stage (code, name, seats, quorum, due rule, reminder,
 * escalation, when it applies) or the fallback holder and the expiry. It works on a copy of the
 * draft and gives it back with `apply`; nothing is published until the editor publishes.
 *
 * A stage a Country Pack requires keeps its code, seats, quorum and conditions (the server refuses
 * a route that changes them); its name, due rule, reminder and escalation stay editable.
 */
import { computed, watch } from 'vue';
import { type ProfileRow, profileName, useProfiles } from '../access';
import {
  CONDITION_OPERATORS, QUORUM_KINDS, RULE_KINDS, type RequestTypeRoutes, type RouteState, type RuleKind, SUBJECT_SCOPE, emptyRule, factName, routeSchema,
} from './forms';
import { type RoutePart, lockReason } from './route-flow';
import { useRouteWords } from './words';

const props = defineProps<{
  requestType: RequestTypeRoutes;
  /** The part to edit; `null` while closed. */
  part: RoutePart | null;
  /** The editor's draft; the form edits a copy. */
  draft: RouteState;
}>();
const emit = defineEmits<{ apply: [draft: RouteState] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, te } = useI18n();
const words = useRouteWords();
const copyOf = (draft: RouteState): RouteState => JSON.parse(JSON.stringify(draft)) as RouteState;
const form = useImansForm(routeSchema, copyOf(props.draft));
// Only the variant's own part has fields the client checks; a stage or the fallback is checked by the server.
const schema = computed(() => (props.part?.kind === 'variant' ? routeSchema : undefined));

watch(open, (opened) => {
  if (opened) form.reset(copyOf(props.draft));
});

const stageIndex = computed(() => (props.part?.kind === 'stage' ? props.part.index : -1));
// The stage being edited, as a list of one for the template (a loop variable stays narrowed in its handlers).
const editedStages = computed(() => form.state.stages.filter((_, index) => index === stageIndex.value));
const locked = computed(() => {
  const stage = editedStages.value[0];
  return stage ? lockReason(stage, props.requestType.requiredStages, words.t) : null;
});
const title = computed(() => {
  if (props.part?.kind === 'stage') return t('huvela.approvals.editor.stage', { number: props.part.index + 1 });
  if (props.part?.kind === 'fallback') return t('huvela.approvals.flow.part_fallback');
  return t('huvela.approvals.flow.part_variant');
});

const profiles = useProfiles();
const profileItems = computed(() => (profiles.data ?? []).map((profile: ProfileRow) => ({ value: profile.key, label: profileName(profile, t) })));
const factItems = computed(() => Object.keys(props.requestType.facts).map(fact => ({ value: fact, label: factName(fact, t, te) })));
const scopeFactItems = computed(() => Object.entries(props.requestType.facts).filter(([, type]) => type === 'legal_entity').map(([fact]) => ({ value: fact, label: factName(fact, t, te) })));
const relationshipFactItems = computed(() => Object.entries(props.requestType.facts).filter(([, type]) => type === 'relationship').map(([fact]) => ({ value: fact, label: factName(fact, t, te) })));
// A Unit Head of a unit the request names (a transfer's destination), read on a date it names.
const unitFactItems = computed(() => Object.entries(props.requestType.facts).filter(([, type]) => type === 'unit').map(([fact]) => ({ value: fact, label: factName(fact, t, te) })));
const dateFactItems = computed(() => Object.entries(props.requestType.facts).filter(([, type]) => type === 'date').map(([fact]) => ({ value: fact, label: factName(fact, t, te) })));
// "Line manager of a fact" is offered only for a Request Type that declares a relationship fact.
const ruleItems = computed(() => RULE_KINDS.filter(kind => kind !== 'person' && (kind !== 'line_manager_of_fact' || relationshipFactItems.value.length > 0)).map((kind): { value: RuleKind; label: string } => ({ value: kind, label: t(`huvela.approvals.rule_kinds.${kind}`) })));
const quorumItems = computed(() => QUORUM_KINDS.map(kind => ({ value: kind, label: t(`huvela.approvals.quorum_kinds.${kind}`) })));
const operatorItems = computed(() => CONDITION_OPERATORS.map(operator => ({ value: operator, label: t(`huvela.approvals.operators.${operator}`) })));
const unitItems = computed(() => [
  { value: 'business_days' as const, label: t('huvela.approvals.editor.business_days') },
  { value: 'calendar_days' as const, label: t('huvela.approvals.editor.calendar_days') },
]);

function addCondition(list: RouteState['conditions']) {
  list.push({ fact: factItems.value[0]?.value ?? '', operator: 'eq', value: '' });
}

function onSubmit() {
  emit('apply', copyOf(form.state));
  form.markSaved();
  open.value = false;
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="form.id"
    :submit-label="t('huvela.approvals.flow.apply')"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.approvals.flow.part_intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="schema"
      :state="form.state"
      class="flex flex-col gap-6"
      @submit="onSubmit"
    >
      <ImansFormSection
        v-if="part?.kind === 'variant'"
        :title="t('huvela.approvals.editor.variant')"
      >
        <UFormField
          name="name"
          :label="t('huvela.approvals.editor.name')"
          required
        >
          <UInput
            v-model="form.state.name"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="priority"
          :label="t('huvela.approvals.editor.priority')"
          :description="t('huvela.approvals.editor.priority_help')"
        >
          <UInput
            v-model.number="form.state.priority"
            class="w-full"
            type="number"
          />
        </UFormField>
        <div class="flex flex-col gap-2">
          <span class="text-sm font-medium">{{ t('huvela.approvals.editor.applies_when') }}</span>
          <div
            v-for="(condition, index) in form.state.conditions"
            :key="index"
            class="grid grid-cols-1 gap-2 @md:grid-cols-4"
          >
            <USelect
              v-model="condition.fact"
              :items="factItems"
              :aria-label="t('huvela.approvals.editor.fact')"
            />
            <USelect
              v-model="condition.operator"
              :items="operatorItems"
              :aria-label="t('huvela.approvals.editor.operator')"
            />
            <UInput
              v-model="condition.value"
              :aria-label="t('huvela.approvals.editor.value')"
            />
            <UButton
              :label="t('huvela.approvals.editor.remove')"
              color="neutral"
              variant="outline"
              @click="form.state.conditions.splice(index, 1)"
            />
          </div>
          <div>
            <UButton
              :label="t('huvela.approvals.editor.add_condition')"
              icon="i-lucide-plus"
              color="neutral"
              variant="outline"
              :disabled="factItems.length === 0"
              @click="addCondition(form.state.conditions)"
            />
          </div>
        </div>
        <UFormField name="retired">
          <USwitch
            v-model="form.state.retired"
            :label="t('huvela.approvals.editor.retired')"
            :description="t('huvela.approvals.editor.retired_help')"
          />
        </UFormField>
      </ImansFormSection>

      <ImansFormSection
        v-for="(stage, editedIndex) in editedStages"
        :key="`${stageIndex}:${editedIndex}`"
        :title="t('huvela.approvals.flow.part_stage')"
      >
        <UAlert
          v-if="locked"
          :title="locked"
          :description="t('huvela.approvals.flow.locked_fields')"
          color="info"
          variant="subtle"
          icon="i-lucide-lock"
        />
        <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
          <UFormField
            :name="`stages.${stageIndex}.key`"
            :label="t('huvela.approvals.editor.stage_key')"
            :description="t('huvela.approvals.editor.stage_key_help')"
            required
          >
            <UInput
              v-model="stage.key"
              class="w-full"
              :disabled="Boolean(locked)"
            />
          </UFormField>
          <UFormField
            :name="`stages.${stageIndex}.label`"
            :label="t('huvela.approvals.editor.stage_label')"
          >
            <UInput
              v-model="stage.label"
              class="w-full"
            />
          </UFormField>
        </div>
        <div
          v-for="(rule, seat) in stage.approvers"
          :key="seat"
          class="grid grid-cols-1 gap-2 @md:grid-cols-4"
        >
          <USelect
            v-model="rule.kind"
            :items="ruleItems"
            :aria-label="t('huvela.approvals.editor.seat', { number: seat + 1 })"
            :disabled="Boolean(locked)"
          />
          <USelect
            v-if="rule.kind === 'line_manager_of_fact'"
            v-model="rule.fact"
            :items="relationshipFactItems"
            :placeholder="t('huvela.approvals.editor.relationship_fact')"
            :aria-label="t('huvela.approvals.editor.relationship_fact')"
            :disabled="Boolean(locked)"
          />
          <UInput
            v-if="rule.kind === 'line_manager' || rule.kind === 'line_manager_of_fact'"
            v-model.number="rule.level"
            type="number"
            :aria-label="t('huvela.approvals.editor.level')"
            :disabled="Boolean(locked)"
          />
          <USelect
            v-if="rule.kind === 'unit_head' && unitFactItems.length > 0"
            v-model="rule.unitFact"
            :items="[{ value: SUBJECT_SCOPE, label: t('huvela.approvals.editor.unit_subject') }, ...unitFactItems]"
            :aria-label="t('huvela.approvals.editor.unit_fact')"
            :disabled="Boolean(locked)"
          />
          <USelect
            v-if="rule.kind === 'unit_head' && rule.unitFact !== SUBJECT_SCOPE && dateFactItems.length > 0"
            v-model="rule.onFact"
            :items="[{ value: SUBJECT_SCOPE, label: t('huvela.approvals.editor.on_activation') }, ...dateFactItems]"
            :aria-label="t('huvela.approvals.editor.on_fact')"
            :disabled="Boolean(locked)"
          />
          <USelect
            v-if="rule.kind === 'profile_holders'"
            v-model="rule.profile"
            :items="profileItems"
            :aria-label="t('huvela.approvals.editor.profile')"
            :disabled="Boolean(locked)"
          />
          <USelect
            v-if="rule.kind === 'profile_holders' && scopeFactItems.length > 0"
            v-model="rule.scopeFact"
            :items="[{ value: SUBJECT_SCOPE, label: t('huvela.approvals.editor.scope_subject') }, ...scopeFactItems]"
            :aria-label="t('huvela.approvals.editor.scope')"
            :disabled="Boolean(locked)"
          />
          <UButton
            v-if="stage.approvers.length > 1 && !locked"
            :label="t('huvela.approvals.editor.remove')"
            color="neutral"
            variant="outline"
            @click="stage.approvers.splice(seat, 1)"
          />
        </div>
        <div v-if="!locked">
          <UButton
            :label="t('huvela.approvals.editor.add_seat')"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            @click="stage.approvers.push(emptyRule())"
          />
        </div>
        <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
          <UFormField
            :name="`stages.${stageIndex}.quorum`"
            :label="t('huvela.approvals.editor.quorum')"
          >
            <USelect
              v-model="stage.quorum"
              class="w-full"
              :items="quorumItems"
              :disabled="Boolean(locked)"
            />
          </UFormField>
          <UFormField
            v-if="stage.quorum === 'n'"
            :name="`stages.${stageIndex}.count`"
            :label="t('huvela.approvals.editor.count')"
          >
            <UInput
              v-model.number="stage.count"
              class="w-full"
              type="number"
              :disabled="Boolean(locked)"
            />
          </UFormField>
          <UFormField
            :name="`stages.${stageIndex}.dueDays`"
            :label="t('huvela.approvals.editor.due')"
            :hint="t('huvela.approvals.editor.optional')"
          >
            <UInput
              v-model.number="stage.dueDays"
              class="w-full"
              type="number"
            />
          </UFormField>
          <UFormField
            :name="`stages.${stageIndex}.dueUnit`"
            :label="t('huvela.approvals.editor.due_unit')"
          >
            <USelect
              v-model="stage.dueUnit"
              class="w-full"
              :items="unitItems"
            />
          </UFormField>
          <UFormField
            :name="`stages.${stageIndex}.reminder`"
            :label="t('huvela.approvals.editor.reminder')"
            :hint="t('huvela.approvals.editor.optional')"
          >
            <UInput
              v-model.number="stage.reminder"
              class="w-full"
              type="number"
            />
          </UFormField>
        </div>
        <UFormField :name="`stages.${stageIndex}.escalate`">
          <USwitch
            v-model="stage.escalate"
            :label="t('huvela.approvals.editor.escalate')"
            :description="t('huvela.approvals.editor.escalate_help')"
          />
        </UFormField>
        <div
          v-if="stage.escalate"
          class="grid grid-cols-1 gap-2 @md:grid-cols-3"
        >
          <USelect
            v-model="stage.escalation.kind"
            :items="ruleItems"
            :aria-label="t('huvela.approvals.editor.escalation')"
          />
          <USelect
            v-if="stage.escalation.kind === 'line_manager_of_fact'"
            v-model="stage.escalation.fact"
            :items="relationshipFactItems"
            :placeholder="t('huvela.approvals.editor.relationship_fact')"
            :aria-label="t('huvela.approvals.editor.relationship_fact')"
          />
          <UInput
            v-if="stage.escalation.kind === 'line_manager' || stage.escalation.kind === 'line_manager_of_fact'"
            v-model.number="stage.escalation.level"
            type="number"
            :aria-label="t('huvela.approvals.editor.level')"
          />
          <USelect
            v-if="stage.escalation.kind === 'profile_holders'"
            v-model="stage.escalation.profile"
            :items="profileItems"
            :aria-label="t('huvela.approvals.editor.profile')"
          />
        </div>
        <div class="flex flex-col gap-2">
          <span class="text-sm font-medium">{{ t('huvela.approvals.editor.stage_applies_when') }}</span>
          <div
            v-for="(condition, index) in stage.conditions"
            :key="index"
            class="grid grid-cols-1 gap-2 @md:grid-cols-4"
          >
            <USelect
              v-model="condition.fact"
              :items="factItems"
              :aria-label="t('huvela.approvals.editor.fact')"
              :disabled="Boolean(locked)"
            />
            <USelect
              v-model="condition.operator"
              :items="operatorItems"
              :aria-label="t('huvela.approvals.editor.operator')"
              :disabled="Boolean(locked)"
            />
            <UInput
              v-model="condition.value"
              :aria-label="t('huvela.approvals.editor.value')"
              :disabled="Boolean(locked)"
            />
            <UButton
              v-if="!locked"
              :label="t('huvela.approvals.editor.remove')"
              color="neutral"
              variant="outline"
              @click="stage.conditions.splice(index, 1)"
            />
          </div>
          <div v-if="!locked">
            <UButton
              :label="t('huvela.approvals.editor.add_condition')"
              icon="i-lucide-plus"
              color="neutral"
              variant="outline"
              :disabled="factItems.length === 0"
              @click="addCondition(stage.conditions)"
            />
          </div>
        </div>
      </ImansFormSection>

      <ImansFormSection
        v-if="part?.kind === 'fallback'"
        :title="t('huvela.approvals.editor.fallback')"
      >
        <p class="text-sm text-muted">
          {{ t('huvela.approvals.editor.fallback_help') }}
        </p>
        <div class="grid grid-cols-1 gap-2 @md:grid-cols-2">
          <USelect
            v-model="form.state.fallback.kind"
            :items="ruleItems"
            :aria-label="t('huvela.approvals.editor.fallback')"
          />
          <USelect
            v-if="form.state.fallback.kind === 'line_manager_of_fact'"
            v-model="form.state.fallback.fact"
            :items="relationshipFactItems"
            :placeholder="t('huvela.approvals.editor.relationship_fact')"
            :aria-label="t('huvela.approvals.editor.relationship_fact')"
          />
          <UInput
            v-if="form.state.fallback.kind === 'line_manager' || form.state.fallback.kind === 'line_manager_of_fact'"
            v-model.number="form.state.fallback.level"
            type="number"
            :aria-label="t('huvela.approvals.editor.level')"
          />
          <USelect
            v-if="form.state.fallback.kind === 'profile_holders'"
            v-model="form.state.fallback.profile"
            :items="profileItems"
            :aria-label="t('huvela.approvals.editor.profile')"
          />
        </div>
        <UFormField
          name="expiryDays"
          :label="t('huvela.approvals.editor.expiry')"
          :description="t('huvela.approvals.editor.expiry_help')"
          :hint="t('huvela.approvals.editor.optional')"
        >
          <UInput
            v-model.number="form.state.expiryDays"
            class="w-full"
            type="number"
          />
        </UFormField>
      </ImansFormSection>
    </UForm>
  </ImansFormSlideover>
</template>
