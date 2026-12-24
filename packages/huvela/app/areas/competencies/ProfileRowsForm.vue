<script setup lang="ts">
/**
 * Sets the expected levels of one scope from a date, in a slideover: the scope (the whole
 * Organization, people who lead others, a Job Family, a Job Level, a family at one level, or a Job)
 * for a new profile, then every competency the scope expects with its level. The row set replaces the scope's from the date chosen (a Change) or
 * what was recorded (a Correction, with a reason); the past stays as it was believed.
 */
import { computed, watch } from 'vue';
import { JobPicker, useJobFamilies, useJobLevels } from '../org';
import { useHuvelaCommand } from '../../kernel/screens';
import CompetencyPicker from './CompetencyPicker.vue';
import { CREATABLE_SCOPES, type CompetencyRow, type Profile, localized, placeFailure, profileFormState, profileInput, profileSchema } from './model';

const props = withDefaults(defineProps<{
  /** The profile as read on `on`; `null` creates one. */
  profile?: Profile | null;
  competencies: readonly CompetencyRow[];
  on: string;
}>(), { profile: null });
const emit = defineEmits<{ saved: [profile: Profile] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const editing = computed(() => Boolean(props.profile));
const form = useImansForm(profileSchema, profileFormState(props.profile, props.on));

watch(open, (opened) => {
  if (opened) form.reset(profileFormState(props.profile, props.on));
});

/** A new scope kind names something else: what was chosen for the previous one is dropped. */
watch(() => form.state.scopeKind, () => {
  if (editing.value) return;
  form.state.refId = '';
  form.state.secondRefId = '';
});

/** The families and levels `org` offers on the first day; a family group is no scope, its families are. */
const families = useJobFamilies(() => ({ on: form.state.validFrom }));
const levels = useJobLevels(() => ({ on: form.state.validFrom }));
const familyItems = computed(() => (families.data ?? []).filter(family => !family.isGroup).map(family => ({ value: family.id, label: family.name, description: family.code })));
const levelItems = computed(() => (levels.data ?? []).map(level => ({ value: level.id, label: level.name, description: level.code })));
const pickFamily = computed(() => form.state.scopeKind === 'job_family' || form.state.scopeKind === 'family_level');
const pickLevel = computed(() => form.state.scopeKind === 'job_level');

const scopeItems = computed(() => CREATABLE_SCOPES.map(kind => ({ value: kind, label: t(`huvela.competencies.scopes.${kind}`), description: t(`huvela.competencies.scopes.${kind}_help`) })));
const kinds = computed(() => [
  { value: 'change', label: t('huvela.competencies.profiles.form.change'), description: t('huvela.competencies.profiles.form.change_help') },
  { value: 'correction', label: t('huvela.competencies.profiles.form.correction'), description: t('huvela.competencies.profiles.form.correction_help') },
]);

function expectedLevelItems(competencyId: string) {
  const row = props.competencies.find(item => item.id === competencyId);
  return (row?.current.levels ?? []).map(level => ({
    value: level.level,
    label: t('huvela.competencies.levels.numbered', { level: level.level, name: localized(level.name, locale.value) }),
  }));
}

function addRow() {
  form.state.rows = [...form.state.rows, { competencyId: '', expectedLevel: 3 }];
}

function removeRow(index: number) {
  form.state.rows = form.state.rows.filter((_, position) => position !== index);
}

const chosen = computed(() => form.state.rows.map(row => row.competencyId).filter(id => id !== ''));

const save = useHuvelaCommand<ReturnType<typeof profileInput>, Profile>('POST', '/api/huvela/ui/competencies/profiles');

async function onSubmit() {
  const saved = await save.run(profileInput(form.state), props.profile ? { expectedVersion: props.profile.version } : {});
  if (!saved) {
    const scopeField = (field: string) => (field.startsWith('scope.secondRefId') ? 'secondRefId' : field.startsWith('scope') ? 'refId' : field);
    const placed = placeFailure(save.fields.map(scopeField), Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, save.message ?? ''])));
    if (placed.strip) form.formError.value = save.message ?? '';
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
    :title="editing ? t('huvela.competencies.profiles.form.edit_title') : t('huvela.competencies.profiles.form.create_title')"
    :form-id="form.id"
    :submit-label="t('huvela.competencies.profiles.form.save')"
    :loading="save.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.competencies.profiles.form.intro') }}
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
        v-if="!editing"
        name="scopeKind"
        :label="t('huvela.competencies.profiles.form.scope')"
        required
      >
        <URadioGroup
          v-model="form.state.scopeKind"
          :items="scopeItems"
        />
      </UFormField>
      <UFormField
        v-if="!editing && form.state.scopeKind === 'job'"
        name="refId"
        :label="t('huvela.competencies.profiles.form.job')"
        required
      >
        <JobPicker
          v-model="form.state.refId"
          :on="form.state.validFrom"
        />
      </UFormField>
      <UFormField
        v-if="!editing && pickFamily"
        name="refId"
        :label="t('huvela.competencies.profiles.form.family')"
        required
      >
        <USelectMenu
          v-model="form.state.refId"
          :items="familyItems"
          value-key="value"
          :placeholder="t('huvela.competencies.profiles.form.family_placeholder')"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="!editing && pickLevel"
        name="refId"
        :label="t('huvela.competencies.profiles.form.level')"
        required
      >
        <USelectMenu
          v-model="form.state.refId"
          :items="levelItems"
          value-key="value"
          :placeholder="t('huvela.competencies.profiles.form.level_placeholder')"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="!editing && form.state.scopeKind === 'family_level'"
        name="secondRefId"
        :label="t('huvela.competencies.profiles.form.level')"
        required
      >
        <USelectMenu
          v-model="form.state.secondRefId"
          :items="levelItems"
          value-key="value"
          :placeholder="t('huvela.competencies.profiles.form.level_placeholder')"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="editing"
        name="kind"
        :label="t('huvela.competencies.profiles.form.kind')"
      >
        <URadioGroup
          v-model="form.state.kind"
          :items="kinds"
        />
      </UFormField>
      <UFormField
        name="validFrom"
        :label="t('huvela.competencies.profiles.form.valid_from')"
        :description="t('huvela.competencies.profiles.form.valid_from_help')"
        required
      >
        <UInput
          v-model="form.state.validFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <ImansFormSection :title="t('huvela.competencies.profiles.form.rows')">
        <div class="flex flex-col gap-3">
          <div
            v-for="(row, index) in form.state.rows"
            :key="index"
            class="flex flex-col gap-2 rounded-md border border-default p-3"
          >
            <CompetencyPicker
              v-model="row.competencyId"
              :name="`rows.${index}.competencyId`"
              :label="t('huvela.competencies.profiles.form.competency')"
              :competencies="competencies"
              :exclude="chosen"
            />
            <UFormField
              :name="`rows.${index}.expectedLevel`"
              :label="t('huvela.competencies.profiles.form.expected_level')"
            >
              <USelect
                v-model="row.expectedLevel"
                :items="expectedLevelItems(row.competencyId)"
                :disabled="row.competencyId === ''"
                class="w-full"
              />
            </UFormField>
            <UButton
              :label="t('huvela.competencies.profiles.form.remove_row')"
              icon="i-lucide-trash-2"
              color="neutral"
              variant="ghost"
              class="self-start"
              @click="removeRow(index)"
            />
          </div>
          <UButton
            :label="t('huvela.competencies.profiles.form.add_row')"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            class="self-start"
            @click="addRow"
          />
        </div>
      </ImansFormSection>
      <UFormField
        name="reason"
        :label="t('huvela.competencies.profiles.form.reason')"
        :hint="form.state.kind === 'correction' ? undefined : t('huvela.competencies.fields.optional')"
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
