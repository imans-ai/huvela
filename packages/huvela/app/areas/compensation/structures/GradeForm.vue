<script setup lang="ts">
/**
 * Creates or changes a Pay Grade in a slideover: code, name, order (lowest first) and the active
 * dates. Retiring it is refused while a Job is mapped to it then.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { type GradeRow, gradeFormState, gradeInput, gradeSchema, placeFailure } from './model';

const props = withDefaults(defineProps<{
  grade?: GradeRow | null;
  nextSort: number;
  today: string;
}>(), { grade: null });
const emit = defineEmits<{ saved: [grade: GradeRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.grade));
const initial = () => gradeFormState(props.grade, { today: props.today, nextSort: props.nextSort });
const form = useImansForm(gradeSchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `compensation-grade:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

const create = useHuvelaCommand<ReturnType<typeof gradeInput>, GradeRow>('POST', '/api/huvela/ui/compensation/grades');
const change = useHuvelaCommand<ReturnType<typeof gradeInput>, GradeRow>('PATCH', () => `/api/huvela/ui/compensation/grades/${props.grade?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const saved = editing.value
    ? await change.run(gradeInput(form.state), { expectedVersion: props.grade!.version })
    : await create.run(gradeInput(form.state), { idempotencyKey });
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
    :title="editing ? t('huvela.compensation.structures.grades.edit_title', { name: grade?.name ?? '' }) : t('huvela.compensation.structures.grades.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.compensation.structures.form.save') : t('huvela.compensation.structures.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.compensation.structures.grades.intro') }}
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
        :label="t('huvela.compensation.structures.fields.code')"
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
        :label="t('huvela.compensation.structures.fields.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="sort"
        :label="t('huvela.compensation.structures.grades.sort')"
        :description="t('huvela.compensation.structures.grades.sort_help')"
        required
      >
        <UInput
          v-model="form.state.sort"
          inputmode="numeric"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="activeFrom"
        :label="t('huvela.compensation.structures.fields.active_from')"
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
        :label="t('huvela.compensation.structures.fields.active_until')"
        :hint="t('huvela.compensation.structures.fields.optional')"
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
