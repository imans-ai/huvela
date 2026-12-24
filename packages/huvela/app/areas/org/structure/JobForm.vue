<script setup lang="ts">
/**
 * Creates a Job or saves a new version of one, in a slideover (the form pattern of
 * `LegalEntityForm.vue`). The code and the Legal Entity restriction apply at once; the title,
 * description, Function flag and pack attributes take effect on the date chosen as a Change, or
 * replace what was recorded as a Correction (with a reason). Each Country Pack in use that keeps
 * Job attributes (the CBO in Brazil) gets its own group of fields; a pack that keeps none shows
 * none. The Job Family, the Job Level and the structured description are optional; changing the
 * level of a Job that has holders needs a reason (it is never a promotion). Whether the Job is
 * visible internally is on for a new Job and dated like the other values.
 */
import { computed, watch } from 'vue';
import { useCatalogOptions } from '../../../kernel/catalog';
import { useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import RequirementLinesEditor from './RequirementLinesEditor.vue';
import { type JobDetail, type JobRow, NONE, jobFormState, jobInput, jobSchema, placeFailure } from './model';
import { useJobAttributeSchemas, useJobFamilies, useJobLevels } from './queries';

const props = withDefaults(defineProps<{
  /** The Job as read on `on`; `null` creates one. */
  job?: JobRow | null;
  on: string;
  /** A new Job's family and level, filled in ("Add a Job here" in the matrix); ignored when editing. */
  preset?: { familyId: string; levelId: string } | null;
}>(), { job: null, preset: null });
const emit = defineEmits<{ saved: [job: JobDetail] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.job));
const initial = () => jobFormState(props.job, { on: props.on, familyId: props.preset?.familyId, levelId: props.preset?.levelId });
const form = useImansForm(jobSchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `org-job:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

const schemas = useJobAttributeSchemas();
/** The packs whose attributes this Job may carry: its entity's pack when restricted, else every pack in use. */
const packs = computed(() => (schemas.data?.packs ?? [])
  .filter(pack => pack.schema.fields.length > 0)
  .filter(pack => !form.state.legalEntityId || pack.legalEntities.some(entity => entity.id === form.state.legalEntityId)));

function attribute(pack: string, key: string): unknown {
  return form.state.packData[pack]?.[key];
}

function setAttribute(pack: string, key: string, value: unknown) {
  form.state.packData = { ...form.state.packData, [pack]: { ...form.state.packData[pack], [key]: value } };
}

const families = useJobFamilies(() => ({ on: form.state.validFrom }));
const levels = useJobLevels(() => ({ on: form.state.validFrom }));
const education = useCatalogOptions('org.education_level');
const familyItems = computed(() => [
  { value: NONE, label: t('huvela.org.structure.architecture.no_family') },
  ...(families.data ?? []).filter(family => !family.isGroup).map(family => ({ value: family.id, label: family.parentName ? `${family.parentName} › ${family.name}` : family.name })),
]);
const levelItems = computed(() => [
  { value: NONE, label: t('huvela.org.structure.architecture.no_level') },
  ...(levels.data ?? []).map(level => ({ value: level.id, label: `${level.name} · ${t(`huvela.org.structure.architecture.tracks.${level.track}`)}` })),
]);
const educationItems = computed(() => [{ value: NONE, label: t('huvela.org.structure.architecture.no_education') }, ...education.options.value]);
const strengths = computed(() => [
  { value: 'required' as const, label: t('huvela.org.structure.architecture.strengths.required') },
  { value: 'preferred' as const, label: t('huvela.org.structure.architecture.strengths.preferred') },
]);

const kinds = computed(() => [
  { value: 'change', label: t('huvela.org.structure.versions.change'), description: t('huvela.org.structure.versions.change_help') },
  { value: 'correction', label: t('huvela.org.structure.versions.correction'), description: t('huvela.org.structure.versions.correction_help') },
]);

const create = useHuvelaCommand<ReturnType<typeof jobInput>, JobDetail>('POST', '/api/huvela/ui/org/jobs');
const change = useHuvelaCommand<ReturnType<typeof jobInput>, JobDetail>('PATCH', () => `/api/huvela/ui/org/jobs/${props.job?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const saved = editing.value
    ? await change.run(jobInput(form.state), { expectedVersion: props.job!.version })
    : await create.run(jobInput(form.state), { idempotencyKey });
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
    :title="editing ? t('huvela.org.structure.jobs.form.edit_title', { name: job?.title ?? '' }) : t('huvela.org.structure.jobs.form.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.org.structure.form.save') : t('huvela.org.structure.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ editing ? t('huvela.org.structure.jobs.form.edit_intro') : t('huvela.org.structure.jobs.form.create_intro') }}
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
        :label="t('huvela.org.structure.versions.kind')"
      >
        <URadioGroup
          v-model="form.state.kind"
          :items="kinds"
        />
      </UFormField>
      <UFormField
        name="validFrom"
        :label="editing ? t('huvela.org.structure.versions.valid_from') : t('huvela.org.structure.jobs.fields.offered_from')"
        :description="editing ? t('huvela.org.structure.versions.valid_from_help') : t('huvela.org.structure.jobs.fields.offered_from_help')"
        required
      >
        <UInput
          v-model="form.state.validFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="code"
        :label="t('huvela.org.structure.jobs.fields.code')"
        :description="t('huvela.org.structure.jobs.fields.code_help')"
        required
      >
        <UInput
          v-model="form.state.code"
          class="w-full"
          maxlength="32"
        />
      </UFormField>
      <UFormField
        name="title"
        :label="t('huvela.org.structure.jobs.fields.title')"
        required
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="description"
        :label="t('huvela.org.structure.jobs.fields.description')"
        :hint="t('huvela.org.structure.fields.optional')"
      >
        <UTextarea
          v-model="form.state.description"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        name="familyId"
        :label="t('huvela.org.structure.architecture.family')"
        :hint="t('huvela.org.structure.fields.optional')"
      >
        <USelect
          v-model="form.state.familyId"
          :items="familyItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="levelId"
        :label="t('huvela.org.structure.architecture.level')"
        :description="t('huvela.org.structure.architecture.level_help')"
        :hint="t('huvela.org.structure.fields.optional')"
      >
        <USelect
          v-model="form.state.levelId"
          :items="levelItems"
          class="w-full"
        />
      </UFormField>
      <ImansFormSection :title="t('huvela.org.structure.architecture.description_section')">
        <div class="flex flex-col gap-4">
          <UFormField
            name="summary"
            :label="t('huvela.org.structure.architecture.summary')"
            :hint="t('huvela.org.structure.fields.optional')"
          >
            <UTextarea
              v-model="form.state.summary"
              class="w-full"
              :rows="2"
            />
          </UFormField>
          <UFormField
            name="responsibilities"
            :label="t('huvela.org.structure.architecture.responsibilities')"
            :description="t('huvela.org.structure.architecture.responsibilities_help')"
            :hint="t('huvela.org.structure.fields.optional')"
          >
            <UTextarea
              v-model="form.state.responsibilities"
              class="w-full"
              :rows="4"
            />
          </UFormField>
          <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
            <UFormField
              name="educationCode"
              :label="t('huvela.org.structure.architecture.education')"
            >
              <USelect
                v-model="form.state.educationCode"
                :items="educationItems"
                class="w-full"
              />
            </UFormField>
            <UFormField
              name="educationStrength"
              :label="t('huvela.org.structure.architecture.strength')"
            >
              <USelect
                v-model="form.state.educationStrength"
                :items="strengths"
                :disabled="form.state.educationCode === NONE"
                class="w-full"
              />
            </UFormField>
            <UFormField
              name="experienceMonths"
              :label="t('huvela.org.structure.architecture.experience_months')"
            >
              <UInput
                v-model="form.state.experienceMonths"
                inputmode="numeric"
                class="w-full"
              />
            </UFormField>
            <UFormField
              name="experienceStrength"
              :label="t('huvela.org.structure.architecture.strength')"
            >
              <USelect
                v-model="form.state.experienceStrength"
                :items="strengths"
                :disabled="form.state.experienceMonths === ''"
                class="w-full"
              />
            </UFormField>
          </div>
          <RequirementLinesEditor
            v-model="form.state.certifications"
            name="certifications"
            :label="t('huvela.org.structure.architecture.certifications')"
          />
          <RequirementLinesEditor
            v-model="form.state.licences"
            name="licences"
            :label="t('huvela.org.structure.architecture.licences')"
          />
          <RequirementLinesEditor
            v-model="form.state.languages"
            name="languages"
            :label="t('huvela.org.structure.architecture.languages')"
            with-level
          />
          <UFormField
            name="workingConditions"
            :label="t('huvela.org.structure.architecture.working_conditions')"
            :hint="t('huvela.org.structure.fields.optional')"
          >
            <UTextarea
              v-model="form.state.workingConditions"
              class="w-full"
              :rows="2"
            />
          </UFormField>
        </div>
      </ImansFormSection>
      <UFormField
        name="usableAsFunction"
        :description="t('huvela.org.structure.jobs.fields.usable_as_function_help')"
      >
        <USwitch
          v-model="form.state.usableAsFunction"
          :label="t('huvela.org.structure.jobs.fields.usable_as_function')"
        />
      </UFormField>
      <UFormField
        name="internallyVisible"
        :description="t('huvela.org.structure.jobs.fields.internally_visible_help')"
      >
        <USwitch
          v-model="form.state.internallyVisible"
          :label="t('huvela.org.structure.jobs.fields.internally_visible')"
        />
      </UFormField>
      <StructurePicker
        v-model="form.state.legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.org.structure.fields.legal_entity_restriction')"
        :none-label="t('huvela.org.structure.fields.any_legal_entity')"
      />
      <ImansFormSection
        v-for="pack in packs"
        :key="pack.pack"
        :title="t('huvela.org.structure.jobs.fields.pack_attributes', { entities: pack.legalEntities.map(entity => entity.name).join(', ') })"
      >
        <div class="flex flex-col gap-4">
          <UFormField
            v-for="field in pack.schema.fields"
            :key="field.key"
            name="packData"
            :label="t(field.labelKey)"
            :required="field.required"
          >
            <USwitch
              v-if="field.type === 'boolean'"
              :model-value="Boolean(attribute(pack.pack, field.key))"
              @update:model-value="setAttribute(pack.pack, field.key, $event)"
            />
            <UInput
              v-else
              :model-value="String(attribute(pack.pack, field.key) ?? '')"
              class="w-full"
              @update:model-value="setAttribute(pack.pack, field.key, String($event))"
            />
          </UFormField>
        </div>
      </ImansFormSection>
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
