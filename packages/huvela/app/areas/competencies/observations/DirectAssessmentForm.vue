<script setup lang="ts">
/**
 * A direct assessment of one report on one knowledge or skill competency (ADR 0120): a level of the
 * competency's scale, read with its anchor before it is chosen, and the note that must go with it.
 * The intro says the person sees it at once and may answer. Opened from a cell of the team matrix;
 * the command decides who may record it.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import ProficiencyLevelInput from '../ProficiencyLevelInput.vue';
import { type LocalizedText, localized, placeFailure } from '../model';
import { type DirectAssessmentFormState, directAssessmentSchema } from './model';
import { BASE } from './queries';

const props = defineProps<{
  relationshipId: string;
  personName: string;
  competency: { readonly versionId: string; readonly name: LocalizedText; readonly levels: readonly { readonly level: number; readonly name: LocalizedText; readonly anchor: LocalizedText }[] } | null;
}>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const blank = (): DirectAssessmentFormState => ({ level: null, note: '' });
const form = useImansForm(directAssessmentSchema, blank());
let idempotencyKey = newKey();

function newKey(): string {
  return `competency-direct-assessment:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(blank());
  idempotencyKey = newKey();
});

const title = computed(() => t('huvela.competencies.direct.title', { name: localized(props.competency?.name, locale.value), person: props.personName }));

interface DirectInput {
  readonly source: { readonly kind: 'direct' };
  readonly relationshipId: string;
  readonly levels: readonly { readonly competencyVersionId: string; readonly level: number; readonly note: string }[];
}

const record = useHuvelaCommand<DirectInput, { readonly written: boolean }>('POST', `${BASE}/assessments`);

/** The form field a refused input names (`levels.0.note` is the note). */
function fieldOf(path: string): string {
  if (path.endsWith('.note')) return 'note';
  if (path.endsWith('.level')) return 'level';
  return path;
}

async function onSubmit() {
  const level = form.state.level;
  if (!props.competency) return;
  if (level === null) {
    form.setServerErrors({ level: t('huvela.competencies.errors.level_invalid') });
    return;
  }
  const saved = await record.run({
    source: { kind: 'direct' },
    relationshipId: props.relationshipId,
    levels: [{ competencyVersionId: props.competency.versionId, level, note: form.state.note.trim() }],
  }, { idempotencyKey });
  if (!saved) {
    const placed = placeFailure(record.fields.map(fieldOf), Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, record.message ?? ''])));
    if (placed.strip) form.formError.value = record.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="form.id"
    :submit-label="t('huvela.competencies.direct.save')"
    :loading="record.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.competencies.direct.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <ProficiencyLevelInput
        v-if="competency"
        v-model="form.state.level"
        name="level"
        :label="t('huvela.competencies.direct.level')"
        :levels="competency.levels"
      />
      <UFormField
        name="note"
        :label="t('huvela.competencies.direct.note')"
        :description="t('huvela.competencies.direct.note_help')"
        required
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="4"
          maxlength="2000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
