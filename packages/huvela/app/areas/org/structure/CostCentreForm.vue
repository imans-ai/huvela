<script setup lang="ts">
/**
 * Creates or changes a Cost Centre in a slideover (the form pattern of `LegalEntityForm.vue`):
 * code (unique in the Organization), name, optional parent and Legal Entity restriction, and the
 * dates it is active. Setting an end date is refused while a unit takes it as its default or a
 * relationship's allocation still uses it, and the refusal says so.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { type CostCentreRow, costCentreFormState, costCentreInput, costCentreSchema, placeFailure } from './model';

const props = withDefaults(defineProps<{
  centre?: CostCentreRow | null;
  /** Every centre, for the parent choice. */
  centres: readonly CostCentreRow[];
  today: string;
}>(), { centre: null });
const emit = defineEmits<{ saved: [centre: CostCentreRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.centre));
const initial = () => costCentreFormState(props.centre, { today: props.today });
const form = useImansForm(costCentreSchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `org-cost-centre:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

const NONE = 'none';
const parents = computed(() => [
  { value: NONE, label: t('huvela.org.structure.fields.none') },
  ...props.centres
    .filter(centre => centre.id !== props.centre?.id)
    .map(centre => ({ value: centre.id, label: `${centre.code} · ${centre.name}` })),
]);
const parent = computed({
  get: () => form.state.parentId || NONE,
  set: (value: string) => {
    form.state.parentId = value === NONE ? '' : value;
  },
});

const create = useHuvelaCommand<ReturnType<typeof costCentreInput>, CostCentreRow>('POST', '/api/huvela/ui/org/cost-centres');
const change = useHuvelaCommand<ReturnType<typeof costCentreInput>, CostCentreRow>('PATCH', () => `/api/huvela/ui/org/cost-centres/${props.centre?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const saved = editing.value
    ? await change.run(costCentreInput(form.state), { expectedVersion: props.centre!.version })
    : await create.run(costCentreInput(form.state), { idempotencyKey });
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
    :title="editing ? t('huvela.org.structure.cost_centres.form.edit_title', { name: centre?.name ?? '' }) : t('huvela.org.structure.cost_centres.form.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.org.structure.form.save') : t('huvela.org.structure.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.org.structure.cost_centres.form.intro') }}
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
        name="code"
        :label="t('huvela.org.structure.cost_centres.fields.code')"
        :description="t('huvela.org.structure.cost_centres.fields.code_help')"
        required
      >
        <UInput
          v-model="form.state.code"
          class="w-full"
          maxlength="32"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t('huvela.org.structure.cost_centres.fields.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="parentId"
        :label="t('huvela.org.structure.cost_centres.fields.parent')"
      >
        <USelectMenu
          v-model="parent"
          class="w-full"
          value-key="value"
          :items="parents"
        />
      </UFormField>
      <StructurePicker
        v-model="form.state.legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.org.structure.fields.legal_entity_restriction')"
        :none-label="t('huvela.org.structure.fields.any_legal_entity')"
      />
      <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
        <UFormField
          name="activeFrom"
          :label="t('huvela.org.structure.cost_centres.fields.active_from')"
          required
        >
          <UInput
            v-model="form.state.activeFrom"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="activeUntil"
          :label="t('huvela.org.structure.cost_centres.fields.active_until')"
          :description="t('huvela.org.structure.cost_centres.fields.active_until_help')"
        >
          <UInput
            v-model="form.state.activeUntil"
            type="date"
            class="w-full"
          />
        </UFormField>
      </div>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
