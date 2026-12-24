<script setup lang="ts">
/**
 * Creates a Position or saves a new version of one, in a slideover (the form pattern of
 * `LegalEntityForm.vue`). The number applies at once; the title, unit, Job, Establishment,
 * capacity, state and handover overlap take effect on the date chosen as a Change, or replace what
 * was recorded as a Correction (with a reason). Changing the unit or the Job of a filled Position
 * also moves its holders: the form says so before saving, and after saving how many Movements were
 * written.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { JobPicker, UnitPicker } from '../structure';
import { POSITION_STATES, type PositionDetail, type PositionRow, positionFormState, positionInput, positionSchema } from './model';

const props = withDefaults(defineProps<{
  /** The Position as read on `on`; `null` creates one. */
  position?: PositionRow | null;
  on: string;
}>(), { position: null });
const emit = defineEmits<{ saved: [position: PositionDetail] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.position));
const initial = () => positionFormState(props.position, { on: props.on });
const form = useImansForm(positionSchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `org-position:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

const kinds = computed(() => [
  { value: 'change', label: t('huvela.org.positions.versions.change'), description: t('huvela.org.positions.versions.change_help') },
  { value: 'correction', label: t('huvela.org.positions.versions.correction'), description: t('huvela.org.positions.versions.correction_help') },
]);
const states = computed(() => POSITION_STATES
  .filter(state => editing.value || state !== 'closed')
  .map(state => ({ value: state, label: t(`huvela.org.positions.states.${state}`), description: t(`huvela.org.positions.states.${state}_help`) })));

/** Whether the save moves the holders: the unit or the Job of a Position somebody holds changes. */
const movesHolders = computed(() => Boolean(props.position)
  && (props.position?.holders ?? 0) > 0
  && (form.state.unitId !== props.position?.unitId || form.state.jobId !== props.position?.jobId));

const create = useHuvelaCommand<ReturnType<typeof positionInput>, PositionDetail>('POST', '/api/huvela/ui/org/positions');
const change = useHuvelaCommand<ReturnType<typeof positionInput>, PositionDetail>('PATCH', () => `/api/huvela/ui/org/positions/${props.position?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);
const toast = useToast();

function placeFailure(fields: readonly string[]): { fields: string[]; strip: boolean } {
  const known = fields.map(field => field.split('.')[0] ?? '').filter(field => field in form.state);
  return { fields: [...new Set(known)], strip: known.length === 0 };
}

async function onSubmit() {
  const command = editing.value ? change : create;
  const saved = editing.value && props.position
    ? await change.run(positionInput(form.state), { expectedVersion: props.position.version })
    : await create.run(positionInput(form.state), { idempotencyKey });
  if (!saved) {
    const placed = placeFailure(command.fields);
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, command.message ?? ''])));
    if (placed.strip) form.formError.value = command.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  if (saved.movements.length > 0) {
    toast.add({ title: t('huvela.org.positions.form.holders_moved', { count: saved.movements.length }, saved.movements.length), color: 'success' });
  }
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="editing ? t('huvela.org.positions.form.edit_title', { number: position?.number ?? '' }) : t('huvela.org.positions.form.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.org.positions.form.save') : t('huvela.org.positions.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ editing ? t('huvela.org.positions.form.edit_intro') : t('huvela.org.positions.form.create_intro') }}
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
        v-if="editing"
        name="kind"
        :label="t('huvela.org.positions.versions.kind')"
      >
        <URadioGroup
          v-model="form.state.kind"
          :items="kinds"
        />
      </UFormField>
      <UFormField
        name="validFrom"
        :label="editing ? t('huvela.org.positions.fields.valid_from') : t('huvela.org.positions.fields.exists_from')"
        :description="editing ? t('huvela.org.positions.fields.valid_from_help') : undefined"
        required
      >
        <UInput
          v-model="form.state.validFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="number"
        :label="t('huvela.org.positions.fields.number')"
        :description="t('huvela.org.positions.fields.number_help')"
        required
      >
        <UInput
          v-model="form.state.number"
          class="w-full"
          maxlength="32"
        />
      </UFormField>
      <UFormField
        name="title"
        :label="t('huvela.org.positions.fields.title')"
        required
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
        />
      </UFormField>
      <StructurePicker
        v-model="form.state.establishmentId"
        kind="establishment"
        name="establishmentId"
        :label="t('huvela.org.positions.fields.establishment')"
        required
      />
      <UFormField
        name="unitId"
        :label="t('huvela.org.positions.fields.unit')"
        required
      >
        <UnitPicker
          v-model="form.state.unitId"
          name="unitId"
          :on="form.state.validFrom"
        />
      </UFormField>
      <UFormField
        name="jobId"
        :label="t('huvela.org.positions.fields.job')"
        required
      >
        <JobPicker
          v-model="form.state.jobId"
          :on="form.state.validFrom"
        />
      </UFormField>
      <UAlert
        v-if="movesHolders"
        color="warning"
        variant="subtle"
        icon="i-lucide-users"
        :title="t('huvela.org.positions.form.moves_holders_title')"
        :description="t('huvela.org.positions.form.moves_holders', { count: position?.holders ?? 0 }, position?.holders ?? 0)"
      />
      <UFormField
        name="capacity"
        :label="t('huvela.org.positions.fields.capacity')"
        :description="t('huvela.org.positions.fields.capacity_help')"
        required
      >
        <UInput
          v-model="form.state.capacity"
          inputmode="decimal"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="state"
        :label="t('huvela.org.positions.fields.state')"
        required
      >
        <URadioGroup
          v-model="form.state.state"
          :items="states"
        />
      </UFormField>
      <UFormField
        name="overlapUntil"
        :label="t('huvela.org.positions.fields.overlap_until')"
        :description="t('huvela.org.positions.fields.overlap_until_help')"
        :hint="t('huvela.org.positions.fields.optional')"
      >
        <UInput
          v-model="form.state.overlapUntil"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="editing"
        name="reason"
        :label="t('huvela.org.positions.fields.reason')"
        :hint="form.state.kind === 'correction' ? undefined : t('huvela.org.positions.fields.optional')"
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
