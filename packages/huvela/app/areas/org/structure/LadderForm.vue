<script setup lang="ts">
/**
 * The ladder generator: drafts one Job per chosen level of a family, all or none. Each Job's title
 * is proposed as "<base title> <level name>" for the user to edit; the server never builds a title
 * by itself. Codes are "<prefix>-<level code>".
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { type JobFamilyRow, type JobLevelRow, type LadderFormState, ladderInput, ladderSchema, placeFailure } from './model';

const props = defineProps<{
  family: JobFamilyRow | null;
  levels: readonly JobLevelRow[];
  today: string;
}>();
const emit = defineEmits<{ saved: [result: { jobIds: string[] }] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const initial = (): LadderFormState => ({
  baseTitle: '',
  codePrefix: props.family?.code ?? '',
  validFrom: props.today,
  levels: props.levels.filter(level => level.track === 'individual_contributor').map(level => ({ levelId: level.id, title: '', include: false })),
});
const form = useImansForm(ladderSchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `org-ladder:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

const levelName = (id: string) => props.levels.find(level => level.id === id)?.name ?? '';

function include(index: number, value: boolean | 'indeterminate') {
  form.state.levels = form.state.levels.map((level, position) => (position === index ? { ...level, include: value === true } : level));
  proposeTitles();
}

function retitle(index: number, value: string | number) {
  form.state.levels = form.state.levels.map((level, position) => (position === index ? { ...level, title: String(value) } : level));
}

/** Proposes a title for every included level still empty, from the base title. */
function proposeTitles() {
  const base = form.state.baseTitle.trim();
  form.state.levels = form.state.levels.map(level => (level.include && level.title.trim() === '' && base !== '' ? { ...level, title: `${base} ${levelName(level.levelId)}` } : level));
}

const generate = useHuvelaCommand<ReturnType<typeof ladderInput>, { jobIds: string[] }>('POST', '/api/huvela/ui/org/jobs/ladder');
const pending = computed(() => generate.pending);

async function onSubmit() {
  if (!props.family) return;
  const saved = await generate.run(ladderInput(form.state, props.family.id), { idempotencyKey });
  if (!saved) {
    const placed = placeFailure(generate.fields, Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, generate.message ?? ''])));
    if (placed.strip) form.formError.value = generate.message ?? '';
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
    :title="t('huvela.org.structure.architecture.ladder.title', { name: family?.name ?? '' })"
    :form-id="form.id"
    :submit-label="t('huvela.org.structure.architecture.ladder.submit')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.org.structure.architecture.ladder.intro') }}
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
        name="baseTitle"
        :label="t('huvela.org.structure.architecture.ladder.base_title')"
        required
      >
        <UInput
          v-model="form.state.baseTitle"
          class="w-full"
          @blur="proposeTitles"
        />
      </UFormField>
      <UFormField
        name="codePrefix"
        :label="t('huvela.org.structure.architecture.ladder.code_prefix')"
        :description="t('huvela.org.structure.architecture.ladder.code_prefix_help')"
        required
      >
        <UInput
          v-model="form.state.codePrefix"
          class="w-full"
          maxlength="20"
        />
      </UFormField>
      <UFormField
        name="validFrom"
        :label="t('huvela.org.structure.jobs.fields.offered_from')"
        required
      >
        <UInput
          v-model="form.state.validFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="levels"
        :label="t('huvela.org.structure.architecture.ladder.levels')"
        :description="t('huvela.org.structure.architecture.ladder.levels_help')"
        required
      >
        <ul class="flex flex-col gap-3">
          <li
            v-for="(level, index) in form.state.levels"
            :key="level.levelId"
            class="flex flex-col gap-2"
          >
            <UCheckbox
              :model-value="level.include"
              :label="levelName(level.levelId)"
              @update:model-value="include(index, $event)"
            />
            <UInput
              v-if="level.include"
              :model-value="level.title"
              :aria-label="t('huvela.org.structure.jobs.fields.title')"
              class="w-full"
              @update:model-value="retitle(index, $event)"
            />
          </li>
        </ul>
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
