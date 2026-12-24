<script setup lang="ts">
/**
 * Creates or changes a Job Level in a slideover: code, name, Career Track (a closed list), rank in
 * the track (unique there), an optional comparable rank that only puts tracks side by side, the
 * scope text and the active dates. The track and rank are locked once a Job version uses the level.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { CAREER_TRACKS, type JobLevelRow, jobLevelFormState, jobLevelInput, jobLevelSchema, placeFailure } from './model';

const props = withDefaults(defineProps<{
  level?: JobLevelRow | null;
  today: string;
}>(), { level: null });
const emit = defineEmits<{ saved: [level: JobLevelRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.level));
const locked = computed(() => props.level?.rankLocked ?? false);
const initial = () => jobLevelFormState(props.level, { today: props.today });
const form = useImansForm(jobLevelSchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `org-job-level:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

const tracks = computed(() => CAREER_TRACKS.map(track => ({ value: track, label: t(`huvela.org.structure.architecture.tracks.${track}`) })));

const create = useHuvelaCommand<ReturnType<typeof jobLevelInput>, JobLevelRow>('POST', '/api/huvela/ui/org/job-levels');
const change = useHuvelaCommand<ReturnType<typeof jobLevelInput>, JobLevelRow>('PATCH', () => `/api/huvela/ui/org/job-levels/${props.level?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const saved = editing.value
    ? await change.run(jobLevelInput(form.state), { expectedVersion: props.level!.version })
    : await create.run(jobLevelInput(form.state), { idempotencyKey });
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
    :title="editing ? t('huvela.org.structure.architecture.levels.edit_title', { name: level?.name ?? '' }) : t('huvela.org.structure.architecture.levels.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.org.structure.form.save') : t('huvela.org.structure.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.org.structure.architecture.levels.intro') }}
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
        name="track"
        :label="t('huvela.org.structure.architecture.track')"
        :description="locked ? t('huvela.org.structure.architecture.levels.locked') : undefined"
        required
      >
        <USelect
          v-model="form.state.track"
          :items="tracks"
          :disabled="locked"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="rankInTrack"
        :label="t('huvela.org.structure.architecture.rank')"
        :description="t('huvela.org.structure.architecture.rank_help')"
        required
      >
        <UInput
          v-model="form.state.rankInTrack"
          inputmode="numeric"
          :disabled="locked"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="comparableRank"
        :label="t('huvela.org.structure.architecture.comparable_rank')"
        :description="t('huvela.org.structure.architecture.comparable_rank_help')"
        :hint="t('huvela.org.structure.fields.optional')"
      >
        <UInput
          v-model="form.state.comparableRank"
          inputmode="numeric"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="scopeText"
        :label="t('huvela.org.structure.architecture.scope_text')"
        :hint="t('huvela.org.structure.fields.optional')"
      >
        <UTextarea
          v-model="form.state.scopeText"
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
