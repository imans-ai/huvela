<script setup lang="ts">
/**
 * Creates or changes a Job Family in a slideover (the form pattern of `LegalEntityForm.vue`): code,
 * name, description, an optional family group (two tiers at most), and the dates it is offered.
 * Setting an end date retires it, refused while a Job version in force then still uses it.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { type JobFamilyRow, NONE, jobFamilyFormState, jobFamilyInput, jobFamilySchema, placeFailure } from './model';

const props = withDefaults(defineProps<{
  family?: JobFamilyRow | null;
  /** Every family, for the group choice. */
  families: readonly JobFamilyRow[];
  today: string;
}>(), { family: null });
const emit = defineEmits<{ saved: [family: JobFamilyRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.family));
const initial = () => jobFamilyFormState(props.family, { today: props.today });
const form = useImansForm(jobFamilySchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `org-job-family:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

/** A group is a family with no parent; a family that already has children cannot join one. */
const groups = computed(() => [
  { value: NONE, label: t('huvela.org.structure.architecture.no_group') },
  ...props.families
    .filter(family => family.id !== props.family?.id && family.parentId === null)
    .map(family => ({ value: family.id, label: family.name })),
]);

const create = useHuvelaCommand<ReturnType<typeof jobFamilyInput>, JobFamilyRow>('POST', '/api/huvela/ui/org/job-families');
const change = useHuvelaCommand<ReturnType<typeof jobFamilyInput>, JobFamilyRow>('PATCH', () => `/api/huvela/ui/org/job-families/${props.family?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const saved = editing.value
    ? await change.run(jobFamilyInput(form.state), { expectedVersion: props.family!.version })
    : await create.run(jobFamilyInput(form.state), { idempotencyKey });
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
    :title="editing ? t('huvela.org.structure.architecture.families.edit_title', { name: family?.name ?? '' }) : t('huvela.org.structure.architecture.families.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.org.structure.form.save') : t('huvela.org.structure.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.org.structure.architecture.families.intro') }}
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
        :label="t('huvela.org.structure.architecture.code')"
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
        :label="t('huvela.org.structure.architecture.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="parentId"
        :label="t('huvela.org.structure.architecture.group')"
        :description="t('huvela.org.structure.architecture.group_help')"
      >
        <USelect
          v-model="form.state.parentId"
          :items="groups"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="description"
        :label="t('huvela.org.structure.architecture.description')"
        :hint="t('huvela.org.structure.fields.optional')"
      >
        <UTextarea
          v-model="form.state.description"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        name="activeFrom"
        :label="t('huvela.org.structure.architecture.active_from')"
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
        :label="t('huvela.org.structure.architecture.active_until')"
        :description="t('huvela.org.structure.architecture.active_until_help')"
        :hint="t('huvela.org.structure.fields.optional')"
      >
        <UInput
          v-model="form.state.activeUntil"
          type="date"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
