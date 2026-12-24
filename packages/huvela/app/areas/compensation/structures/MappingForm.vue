<script setup lang="ts">
/**
 * Maps a Job to a Pay Grade from a date, for the whole Organization or for one Legal Entity (which
 * wins there), with the job-evaluation evidence (method, result, date, note). "No grade" ends the
 * mapping from that day. A Correction replaces what was recorded and needs a reason. Changing a
 * mapping moves comparisons and worklists, never anyone's pay.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { EVALUATION_METHODS, type GradeRow, type MappingReading, NONE, mappingFormState, mappingInput, mappingSchema, placeFailure } from './model';

const props = withDefaults(defineProps<{
  job: { jobId: string; jobTitle: string } | null;
  /** The mapping in force being changed; `null` adds one. */
  mapping?: MappingReading | null;
  grades: readonly GradeRow[];
  today: string;
}>(), { mapping: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const initial = () => mappingFormState(props.mapping, { today: props.today });
const form = useImansForm(mappingSchema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const gradeItems = computed(() => [
  { value: NONE, label: t('huvela.compensation.structures.mappings.no_grade') },
  ...props.grades.filter(grade => grade.active).map(grade => ({ value: grade.id, label: `${grade.code} · ${grade.name}` })),
]);
const methods = computed(() => EVALUATION_METHODS.map(method => ({ value: method, label: t(`huvela.compensation.structures.mappings.methods.${method}`) })));
const kinds = computed(() => [
  { value: 'change', label: t('huvela.compensation.structures.versions.change'), description: t('huvela.compensation.structures.versions.change_help') },
  { value: 'correction', label: t('huvela.compensation.structures.versions.correction'), description: t('huvela.compensation.structures.versions.correction_help') },
]);

const save = useHuvelaCommand<ReturnType<typeof mappingInput>, MappingReading>('POST', '/api/huvela/ui/compensation/grade-mappings');

async function onSubmit() {
  if (!props.job) return;
  const saved = await save.run(mappingInput(form.state, props.job.jobId), props.mapping ? { expectedVersion: props.mapping.version } : {});
  if (!saved) {
    const placed = placeFailure(save.fields, Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, save.message ?? ''])));
    if (placed.strip) form.formError.value = save.message ?? '';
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
    :title="t('huvela.compensation.structures.mappings.form_title', { job: job?.jobTitle ?? '' })"
    :form-id="form.id"
    :submit-label="t('huvela.compensation.structures.form.save')"
    :loading="save.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.compensation.structures.mappings.intro') }}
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
        v-if="mapping"
        name="kind"
        :label="t('huvela.compensation.structures.versions.kind')"
      >
        <URadioGroup
          v-model="form.state.kind"
          :items="kinds"
        />
      </UFormField>
      <StructurePicker
        v-if="!mapping"
        v-model="form.state.legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.compensation.structures.mappings.legal_entity')"
        :none-label="t('huvela.compensation.structures.mappings.whole_organization')"
      />
      <UFormField
        name="gradeId"
        :label="t('huvela.compensation.structures.mappings.grade')"
        required
      >
        <USelect
          v-model="form.state.gradeId"
          :items="gradeItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="validFrom"
        :label="t('huvela.compensation.structures.versions.valid_from')"
        required
      >
        <UInput
          v-model="form.state.validFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <ImansFormSection :title="t('huvela.compensation.structures.mappings.evidence')">
        <div class="flex flex-col gap-4">
          <UFormField
            name="method"
            :label="t('huvela.compensation.structures.mappings.method')"
          >
            <USelect
              v-model="form.state.method"
              :items="methods"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="result"
            :label="t('huvela.compensation.structures.mappings.result')"
            :description="t('huvela.compensation.structures.mappings.result_help')"
            :hint="t('huvela.compensation.structures.fields.optional')"
          >
            <UInput
              v-model="form.state.result"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="evaluatedOn"
            :label="t('huvela.compensation.structures.mappings.evaluated_on')"
            :hint="t('huvela.compensation.structures.fields.optional')"
          >
            <UInput
              v-model="form.state.evaluatedOn"
              type="date"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="note"
            :label="t('huvela.compensation.structures.mappings.note')"
            :hint="t('huvela.compensation.structures.fields.optional')"
          >
            <UTextarea
              v-model="form.state.note"
              class="w-full"
              :rows="3"
            />
          </UFormField>
        </div>
      </ImansFormSection>
      <UFormField
        name="reason"
        :label="t('huvela.compensation.structures.fields.reason')"
        :hint="form.state.kind === 'correction' ? undefined : t('huvela.compensation.structures.fields.optional')"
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
