<script setup lang="ts">
/**
 * Creates a unit or saves a new version of one, in a slideover (the form pattern of
 * `LegalEntityForm.vue`). A new unit opens on the date chosen; an edit takes effect on the date
 * chosen (a future date schedules it) as a Change, or replaces what was recorded as a Correction,
 * which needs a reason. The parent is picked in the tree as of that date, the unit's own subtree
 * greyed out; a refusal (a cycle, a parent closed by then, a Legal Entity mismatch) lands on the
 * field it names.
 *
 * `mode="move"` is the move form of the chart: only the new parent, the date and a reason, with the
 * parent filled in when a unit was dropped on another and the date filled in. It saves nothing
 * until it is submitted, and the same command checks cycles and dates.
 */
import { computed, watch } from 'vue';
import { useCatalogOptions } from '../../../kernel/catalog';
import { useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import CostCentrePicker from './CostCentrePicker.vue';
import UnitPicker from './UnitPicker.vue';
import { type UnitDetail, type UnitNode, placeFailure, subtreeOf, unitFormState, unitInput, unitSchema } from './model';
import { useOrgChoices } from './queries';

const props = withDefaults(defineProps<{
  /** The unit as read on `on`; `null` creates one. */
  unit?: UnitNode | null;
  /** The date the page reads: the default date of the new version. */
  on: string;
  /** The parent a new unit starts under. */
  parentId?: string | null;
  /** `move` shows only the parent, the date and the reason, for a unit that changes place. */
  mode?: 'edit' | 'move';
  /** In `move` mode, the new parent a drop filled in; `null` leaves the current one to be changed. */
  moveTo?: string | null;
}>(), { unit: null, parentId: null, mode: 'edit', moveTo: null });
const emit = defineEmits<{ saved: [unit: UnitDetail] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.unit));
const moving = computed(() => props.mode === 'move' && editing.value);
const initial = () => {
  const state = unitFormState(props.unit, { on: props.on, parentId: props.parentId });
  if (moving.value && props.moveTo !== null) state.parentId = props.moveTo;
  return state;
};
const form = useImansForm(unitSchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `org-unit:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

const types = useCatalogOptions('org.unit_type', () => ({ on: form.state.validFrom, legalEntityId: form.state.legalEntityId || undefined }));
const choices = useOrgChoices(() => ({ on: form.state.validFrom }));
const ownSubtree = computed(() => (props.unit ? subtreeOf(choices.data?.units ?? [], props.unit.id) : []));
const kinds = computed(() => [
  { value: 'change', label: t('huvela.org.structure.versions.change'), description: t('huvela.org.structure.versions.change_help') },
  { value: 'correction', label: t('huvela.org.structure.versions.correction'), description: t('huvela.org.structure.versions.correction_help') },
]);

const create = useHuvelaCommand<ReturnType<typeof unitInput>, UnitDetail>('POST', '/api/huvela/ui/org/units');
const change = useHuvelaCommand<ReturnType<typeof unitInput>, UnitDetail>('PATCH', () => `/api/huvela/ui/org/units/${props.unit?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const saved = editing.value
    ? await change.run(unitInput(form.state), { expectedVersion: props.unit!.version })
    : await create.run(unitInput(form.state), { idempotencyKey });
  if (!saved) {
    const placed = placeFailure(command.fields, Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, command.message ?? ''])));
    if (placed.strip) form.formError.value = command.message ?? '';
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
    :title="moving ? t('huvela.org.structure.units.form_move.title', { name: unit?.name ?? '' }) : editing ? t('huvela.org.structure.units.form.edit_title', { name: unit?.name ?? '' }) : t('huvela.org.structure.units.form.create_title')"
    :form-id="form.id"
    :submit-label="moving ? t('huvela.org.structure.units.form_move.submit') : editing ? t('huvela.org.structure.form.save') : t('huvela.org.structure.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ moving ? t('huvela.org.structure.units.form_move.intro') : editing ? t('huvela.org.structure.units.form.edit_intro') : t('huvela.org.structure.units.form.create_intro') }}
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
        v-if="editing && !moving"
        name="kind"
        :label="t('huvela.org.structure.versions.kind')"
      >
        <URadioGroup
          v-model="form.state.kind"
          :items="kinds"
        />
      </UFormField>
      <UFormField
        name="validFrom"
        :label="editing ? t('huvela.org.structure.versions.valid_from') : t('huvela.org.structure.units.fields.opened_on')"
        :description="editing ? t('huvela.org.structure.versions.valid_from_help') : t('huvela.org.structure.units.fields.opened_on_help')"
        required
      >
        <UInput
          v-model="form.state.validFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="!moving"
        name="name"
        :label="t('huvela.org.structure.units.fields.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="!moving"
        name="typeCode"
        :label="t('huvela.org.structure.units.fields.type')"
        :description="t('huvela.org.structure.units.fields.type_help')"
        required
      >
        <USelect
          v-model="form.state.typeCode"
          class="w-full"
          :items="types.options.value"
        />
      </UFormField>
      <UFormField
        name="parentId"
        :label="t('huvela.org.structure.units.fields.parent')"
        :description="t('huvela.org.structure.units.fields.parent_help')"
      >
        <UnitPicker
          v-model="form.state.parentId"
          name="parentId"
          :on="form.state.validFrom"
          :disabled-ids="ownSubtree"
          :placeholder="t('huvela.org.structure.units.fields.no_parent')"
          clearable
        />
      </UFormField>
      <StructurePicker
        v-if="!moving"
        v-model="form.state.legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.org.structure.fields.legal_entity_restriction')"
        :none-label="t('huvela.org.structure.fields.any_legal_entity')"
      />
      <UFormField
        v-if="!moving"
        name="defaultCostCentreId"
        :label="t('huvela.org.structure.units.fields.default_cost_centre')"
        :description="t('huvela.org.structure.units.fields.default_cost_centre_help')"
      >
        <CostCentrePicker
          v-model="form.state.defaultCostCentreId"
          :on="form.state.validFrom"
          :legal-entity-id="form.state.legalEntityId || null"
          :none-label="t('huvela.org.structure.fields.none')"
        />
      </UFormField>
      <UFormField
        v-if="editing"
        name="reason"
        :label="t('huvela.org.structure.fields.reason')"
        :hint="form.state.kind === 'correction' ? undefined : t('huvela.org.structure.fields.optional')"
        :required="form.state.kind === 'correction'"
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
