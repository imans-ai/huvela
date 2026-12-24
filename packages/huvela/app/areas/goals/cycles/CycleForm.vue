<script setup lang="ts">
/**
 * Creates or changes a Goal Cycle in a slideover: its name and code, the four dates of its phase
 * line, its scope, its time zone and the settings. A create sends an idempotency
 * key (one per opened form), a change the version it was opened on. A refusal lands on the fields
 * it names, or in the strip above the actions.
 */
import { computed, watch } from 'vue';
import { UnitPicker } from '../../org';
import { StructurePicker } from '../../../kernel/structure';
import {
  APPROVAL_MODES, type CycleView, NO_PARENT, PERSON_VISIBILITIES, UPDATE_CADENCES, cycleFieldOf, cycleInput, cycleSchema, cycleState, newIdempotencyKey,
  placeRefusal,
} from './model';
import { useChangeCycle, useCreateCycle, useGoalCycles } from './queries';

const props = withDefaults(defineProps<{ cycle?: CycleView | null }>(), { cycle: null });
const emit = defineEmits<{ saved: [cycle: CycleView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => props.cycle !== null);
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const form = useImansForm(cycleSchema, cycleState(props.cycle, { timeZone: browserZone() }));
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(cycleState(props.cycle, { timeZone: browserZone() }));
  idempotencyKey = newIdempotencyKey();
});

const intl = Intl as typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] };
const zones = intl.supportedValuesOf ? intl.supportedValuesOf('timeZone') : ['UTC'];
const cycles = useGoalCycles();
const parentItems = computed(() => [
  { value: NO_PARENT, label: t('huvela.goals.cycles.form.no_parent') },
  ...(cycles.data ?? []).filter(item => item.id !== props.cycle?.id && item.state === 'open').map(item => ({ value: item.id, label: item.name })),
]);
const scopeItems = computed(() => (['organization', 'org_unit', 'legal_entity'] as const).map(kind => ({ value: kind, label: t(`huvela.goals.cycles.scopes.${kind}`) })));
const approvalItems = computed(() => APPROVAL_MODES.map(mode => ({ value: mode, label: t(`huvela.goals.cycles.approval.${mode}`) })));
const cadenceItems = computed(() => UPDATE_CADENCES.map(cadence => ({ value: cadence, label: t(`huvela.goals.cycles.cadence.${cadence}`) })));
const visibilityItems = computed(() => PERSON_VISIBILITIES.map(visibility => ({ value: visibility, label: t(`huvela.goals.plans.visibility.${visibility}`) })));

const create = useCreateCycle();
const change = useChangeCycle(() => props.cycle?.id ?? '');
const pending = computed(() => create.pending || change.pending);

async function onSubmit(): Promise<void> {
  const command = editing.value ? change : create;
  const saved = editing.value
    ? await change.run(cycleInput(form.state), { expectedVersion: props.cycle!.version })
    : await create.run(cycleInput(form.state), { idempotencyKey });
  if (!saved) {
    const placed = placeRefusal(command.fields, cycleFieldOf);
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
    :title="editing ? t('huvela.goals.cycles.form.edit_title') : t('huvela.goals.cycles.form.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.goals.cycles.form.save') : t('huvela.goals.cycles.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.goals.cycles.form.intro') }}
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
        name="name"
        :label="t('huvela.goals.cycles.fields.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="code"
        :label="t('huvela.goals.cycles.fields.code')"
        :description="t('huvela.goals.cycles.fields.code_help')"
        required
      >
        <UInput
          v-model="form.state.code"
          class="w-full"
          maxlength="40"
        />
      </UFormField>
      <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
        <UFormField
          name="startsOn"
          :label="t('huvela.goals.cycles.fields.starts_on')"
          required
        >
          <UInput
            v-model="form.state.startsOn"
            class="w-full"
            type="date"
          />
        </UFormField>
        <UFormField
          name="endsOn"
          :label="t('huvela.goals.cycles.fields.ends_on')"
          required
        >
          <UInput
            v-model="form.state.endsOn"
            class="w-full"
            type="date"
          />
        </UFormField>
        <UFormField
          name="planLockOn"
          :label="t('huvela.goals.cycles.fields.plan_lock_on')"
          :description="t('huvela.goals.cycles.fields.plan_lock_on_help')"
          required
        >
          <UInput
            v-model="form.state.planLockOn"
            class="w-full"
            type="date"
          />
        </UFormField>
        <UFormField
          name="closingOpensOn"
          :label="t('huvela.goals.cycles.fields.closing_opens_on')"
          :description="t('huvela.goals.cycles.fields.closing_opens_on_help')"
          required
        >
          <UInput
            v-model="form.state.closingOpensOn"
            class="w-full"
            type="date"
          />
        </UFormField>
      </div>
      <UFormField
        name="parentId"
        :label="t('huvela.goals.cycles.fields.parent')"
        :description="t('huvela.goals.cycles.fields.parent_help')"
      >
        <USelect
          v-model="form.state.parentId"
          class="w-full"
          :items="parentItems"
        />
      </UFormField>
      <UFormField
        name="scopeKind"
        :label="t('huvela.goals.cycles.fields.scope')"
        :description="t('huvela.goals.cycles.fields.scope_help')"
        required
      >
        <USelect
          v-model="form.state.scopeKind"
          class="w-full"
          :items="scopeItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.scopeKind === 'org_unit'"
        name="scopeUnitId"
        :label="t('huvela.goals.cycles.fields.scope_unit')"
        required
      >
        <UnitPicker
          v-model="form.state.scopeUnitId"
          name="scopeUnitId"
          :on="form.state.startsOn"
        />
      </UFormField>
      <StructurePicker
        v-if="form.state.scopeKind === 'legal_entity'"
        v-model="form.state.scopeLegalEntityId"
        kind="legal_entity"
        name="scopeLegalEntityId"
        :label="t('huvela.goals.cycles.fields.scope_legal_entity')"
        required
      />
      <UFormField
        name="timeZone"
        :label="t('huvela.goals.cycles.fields.time_zone')"
        :description="t('huvela.goals.cycles.fields.time_zone_help')"
        required
      >
        <USelectMenu
          v-model="form.state.timeZone"
          class="w-full"
          :items="zones"
        />
      </UFormField>
      <ImansSectionHeader
        :title="t('huvela.goals.cycles.form.settings')"
        :level="3"
      />
      <UFormField
        name="approval"
        :label="t('huvela.goals.cycles.fields.approval')"
        :description="t('huvela.goals.cycles.fields.approval_help')"
      >
        <USelect
          v-model="form.state.approval"
          class="w-full"
          :items="approvalItems"
        />
      </UFormField>
      <UFormField
        name="updateCadence"
        :label="t('huvela.goals.cycles.fields.update_cadence')"
      >
        <USelect
          v-model="form.state.updateCadence"
          class="w-full"
          :items="cadenceItems"
        />
      </UFormField>
      <UFormField
        name="graceDays"
        :label="t('huvela.goals.cycles.fields.grace_days')"
        :description="t('huvela.goals.cycles.fields.grace_days_help')"
      >
        <UInputNumber
          v-model="form.state.graceDays"
          class="w-full"
          :min="0"
          :max="30"
        />
      </UFormField>
      <UFormField
        name="personGoalVisibility"
        :label="t('huvela.goals.cycles.fields.person_goal_visibility')"
        :description="t('huvela.goals.cycles.fields.person_goal_visibility_help')"
      >
        <USelect
          v-model="form.state.personGoalVisibility"
          class="w-full"
          :items="visibilityItems"
        />
      </UFormField>
      <UFormField
        name="goalWeights"
        :label="t('huvela.goals.cycles.fields.goal_weights')"
        :description="t('huvela.goals.cycles.fields.goal_weights_help')"
      >
        <USwitch v-model="form.state.goalWeights" />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
