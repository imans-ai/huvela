<script setup lang="ts">
/**
 * Creates a competency or writes its next version, in a slideover (the form pattern of
 * `LegalEntityForm.vue`). Texts are edited in the reader's language; the other languages already
 * recorded are kept. Every save of an existing competency is a new version: closed reviews keep the
 * wording they asked. Behaviours are ordered guidance; anchors per level are optional and replace
 * the scale's generic anchor for this competency only. A competency of group `values` may cite one
 * of the Organization's Company Values; the form warns when it cites none.
 */
import { computed, watch } from 'vue';
import { useCatalogOptions } from '../../kernel/catalog';
import { useHuvelaCommand } from '../../kernel/screens';
import {
  COMPETENCY_KINDS, type CompetencyDetail, type CompetencyGroup, type CompetencyRow, NO_VALUE, type ScaleFamily, type ScaleVersion, VALUES_GROUP,
  companyValueLabel, competencyFormState, competencyInput, competencySchema, groupLabel, localized, placeFailure,
} from './model';

const props = withDefaults(defineProps<{
  /** The competency as read; `null` creates one. */
  competency?: CompetencyRow | null;
  groups: readonly CompetencyGroup[];
  scales: readonly ScaleFamily[];
}>(), { competency: null });
const emit = defineEmits<{ saved: [competency: CompetencyDetail] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const editing = computed(() => Boolean(props.competency));
const latestScales = computed(() => props.scales.map(family => family.versions.find(version => version.latest) ?? family.versions[0]).filter((version): version is ScaleVersion => version !== undefined));
const initial = () => competencyFormState(props.competency, locale.value, {
  groupCode: props.groups[0]?.code ?? '',
  scaleVersionId: latestScales.value[0]?.id ?? '',
});
const form = useImansForm(competencySchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `competency:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

const kinds = computed(() => [
  { value: 'none', label: t('huvela.competencies.kinds.none') },
  ...COMPETENCY_KINDS.map(kind => ({ value: kind, label: t(`huvela.competencies.kinds.${kind}`), description: t(`huvela.competencies.kinds.${kind}_help`) })),
]);
const groupItems = computed(() => props.groups.map(group => ({ value: group.code, label: groupLabel(group, locale.value, t) })));
const scaleItems = computed(() => {
  const versions = props.scales.flatMap(family => family.versions)
    .filter(version => version.latest || version.id === props.competency?.current.scaleVersionId);
  return versions.map(version => ({
    value: version.id,
    label: t('huvela.competencies.scales.version_label', { name: localized(version.name, locale.value), number: version.number }),
  }));
});
/** The active Company Values, and the one the competency already cites even if it was retired since. */
const companyValues = useCatalogOptions('org.company_value');
const valueItems = computed(() => {
  const cited = props.competency?.current.companyValue;
  const active = companyValues.options.value;
  const keep = cited && !active.some(item => item.value === cited.code) ? [{ value: cited.code, label: companyValueLabel(cited, locale.value, t) }] : [];
  return [{ value: NO_VALUE, label: t('huvela.competencies.fields.company_value_none') }, ...keep, ...active];
});
const citesValues = computed(() => form.state.groupCode === VALUES_GROUP);

const scaleLevels = computed(() => props.scales.flatMap(family => family.versions).find(version => version.id === form.state.scaleVersionId)?.levels ?? []);

function addBehaviour() {
  form.state.behaviours = [...form.state.behaviours, { id: null, text: '' }];
}

function removeBehaviour(index: number) {
  form.state.behaviours = form.state.behaviours.filter((_, position) => position !== index);
}

function setAnchor(level: number, value: string) {
  form.state.anchors = { ...form.state.anchors, [String(level)]: value };
}

const create = useHuvelaCommand<ReturnType<typeof competencyInput>, CompetencyDetail>('POST', '/api/huvela/ui/competencies');
const change = useHuvelaCommand<ReturnType<typeof competencyInput>, CompetencyDetail>('PATCH', () => `/api/huvela/ui/competencies/${props.competency?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const input = competencyInput(form.state, props.competency, locale.value);
  const saved = editing.value
    ? await change.run(input, { expectedVersion: props.competency!.version })
    : await create.run(input, { idempotencyKey });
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
    :title="editing ? t('huvela.competencies.form.edit_title', { name: localized(competency?.current.name, locale) }) : t('huvela.competencies.form.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.competencies.form.save') : t('huvela.competencies.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ editing ? t('huvela.competencies.form.edit_intro') : t('huvela.competencies.form.create_intro') }}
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
        name="name"
        :label="t('huvela.competencies.fields.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="code"
        :label="t('huvela.competencies.fields.code')"
        :description="t('huvela.competencies.fields.code_help')"
        required
      >
        <UInput
          v-model="form.state.code"
          class="w-full"
          maxlength="32"
        />
      </UFormField>
      <UFormField
        name="description"
        :label="t('huvela.competencies.fields.description')"
        :hint="t('huvela.competencies.fields.optional')"
      >
        <UTextarea
          v-model="form.state.description"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        name="groupCode"
        :label="t('huvela.competencies.fields.group')"
        required
      >
        <USelect
          v-model="form.state.groupCode"
          :items="groupItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="citesValues"
        name="companyValue"
        :label="t('huvela.competencies.fields.company_value')"
        :description="t('huvela.competencies.fields.company_value_help')"
      >
        <USelect
          v-model="form.state.companyValue"
          :items="valueItems"
          class="w-full"
        />
      </UFormField>
      <UAlert
        v-if="citesValues && form.state.companyValue === NO_VALUE"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="t('huvela.competencies.fields.company_value_missing')"
      />
      <UFormField
        name="kind"
        :label="t('huvela.competencies.fields.kind')"
        :description="t('huvela.competencies.fields.kind_help')"
      >
        <URadioGroup
          v-model="form.state.kind"
          :items="kinds"
        />
      </UFormField>
      <UFormField
        name="scaleVersionId"
        :label="t('huvela.competencies.fields.scale')"
        :description="t('huvela.competencies.fields.scale_help')"
        required
      >
        <USelect
          v-model="form.state.scaleVersionId"
          :items="scaleItems"
          class="w-full"
        />
      </UFormField>
      <ImansFormSection :title="t('huvela.competencies.fields.behaviours')">
        <div class="flex flex-col gap-3">
          <p class="text-sm text-muted">
            {{ t('huvela.competencies.fields.behaviours_help') }}
          </p>
          <div
            v-for="(behaviour, index) in form.state.behaviours"
            :key="behaviour.id ?? `new-${index}`"
            class="flex items-start gap-2"
          >
            <UFormField
              :name="`behaviours.${index}.text`"
              :label="t('huvela.competencies.fields.behaviour', { number: index + 1 })"
              class="flex-1"
            >
              <UTextarea
                v-model="behaviour.text"
                class="w-full"
                :rows="2"
              />
            </UFormField>
            <UButton
              icon="i-lucide-trash-2"
              color="neutral"
              variant="ghost"
              class="mt-6"
              :aria-label="t('huvela.competencies.fields.remove_behaviour', { number: index + 1 })"
              @click="removeBehaviour(index)"
            />
          </div>
          <UButton
            :label="t('huvela.competencies.fields.add_behaviour')"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            class="self-start"
            @click="addBehaviour"
          />
        </div>
      </ImansFormSection>
      <ImansFormSection
        v-if="scaleLevels.length > 0"
        :title="t('huvela.competencies.fields.anchors')"
      >
        <div class="flex flex-col gap-3">
          <p class="text-sm text-muted">
            {{ t('huvela.competencies.fields.anchors_help') }}
          </p>
          <UFormField
            v-for="level in scaleLevels"
            :key="level.level"
            name="anchors"
            :label="t('huvela.competencies.levels.numbered', { level: level.level, name: localized(level.name, locale) })"
            :hint="t('huvela.competencies.fields.optional')"
          >
            <UTextarea
              :model-value="form.state.anchors[String(level.level)] ?? ''"
              :placeholder="localized(level.anchor, locale)"
              class="w-full"
              :rows="2"
              @update:model-value="setAnchor(level.level, String($event))"
            />
          </UFormField>
        </div>
      </ImansFormSection>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
