<script setup lang="ts">
/**
 * Creates or edits a Review Programme in a slideover: its name, the template it enrols into, the
 * anchor (with the months and days after admission for `admission`), the stage dates as days from
 * the anchor date, and who it takes in (a Legal Entity, a unit with or without the units below it,
 * a minimum of days since admission). A new programme may start from a Country Pack preset: the
 * anchor and the stage dates are then the preset's and are shown, not edited. One column on a
 * phone; the server checks every rule and its refusal is shown in the form.
 *
 * @example
 * <ProgrammeForm v-model:open="open" :programme="editing" @saved="programmes.refresh()" />
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { UnitPicker } from '../../org';
import { StructurePicker } from '../../../kernel/structure';
import { localized } from '../reviews/form-model';
import { useProgrammeCommands, useProgrammeOptions } from './queries';
import { type ProgrammeBody, type ProgrammePredicate, type ProgrammeView, STAGE_OFFSETS, type StageOffset, type StageOffsets } from './types';

const props = withDefaults(defineProps<{ programme?: ProgrammeView | null }>(), { programme: null });
const emit = defineEmits<{ saved: [programme: ProgrammeView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const options = useProgrammeOptions();
const commands = useProgrammeCommands(() => props.programme?.id ?? '');
const editing = computed(() => props.programme !== null);

/** The choice of a preset; `custom` is a programme of the Organization's own. */
const CUSTOM = 'custom';
const ADMISSION = 'admission';
const DEFAULT_OFFSETS: StageOffsets = { opens: -30, answeringDue: -10, answeringCutoff: -3, conclusionDue: 0, releaseFrom: 0, releaseUntil: 14 };

interface ProgrammeFormState {
  source: string;
  name: string;
  templateId: string;
  anchor: string;
  months: number;
  days: number;
  opens: number;
  answeringDue: number;
  answeringCutoff: number;
  conclusionDue: number;
  releaseFrom: number;
  releaseUntil: number;
  legalEntityId: string | null;
  unitId: string | null;
  descendants: boolean;
  minDays: number;
}

const offset = z.number().int().min(-730).max(730);
const schema = z.object({
  source: z.string(),
  name: z.string().trim().min(1).max(120),
  templateId: z.string().min(1),
  anchor: z.string().min(1),
  months: z.number().int().min(0).max(120),
  days: z.number().int().min(0).max(1460),
  opens: offset,
  answeringDue: offset,
  answeringCutoff: offset,
  conclusionDue: offset,
  releaseFrom: offset,
  releaseUntil: offset,
  legalEntityId: z.string().nullable(),
  unitId: z.string().nullable(),
  descendants: z.boolean(),
  minDays: z.number().int().min(0).max(3650),
});

const numberParameter = (parameters: Readonly<Record<string, unknown>>, key: string): number => {
  const value = parameters[key];
  return typeof value === 'number' ? value : 0;
};

function stateOf(programme: ProgrammeView | null): ProgrammeFormState {
  const predicates = programme?.rule.predicates ?? [];
  const entities = predicates.find(predicate => predicate.kind === 'legal_entity')?.values ?? [];
  const unit = predicates.find((predicate): predicate is Extract<ProgrammePredicate, { kind: 'unit' }> => predicate.kind === 'unit');
  const offsets = programme?.offsets ?? DEFAULT_OFFSETS;
  return {
    source: programme?.preset?.code ?? CUSTOM,
    name: programme?.name ?? '',
    templateId: programme?.template.id ?? '',
    anchor: programme?.anchor.kind ?? ADMISSION,
    months: programme ? numberParameter(programme.anchor.parameters, 'months') : 6,
    days: programme ? numberParameter(programme.anchor.parameters, 'days') : 0,
    ...offsets,
    legalEntityId: entities.length === 1 ? entities[0] ?? null : null,
    unitId: unit?.values[0] ?? null,
    descendants: unit?.descendants ?? true,
    minDays: programme?.rule.minDaysSinceAdmission ?? 0,
  };
}

const form = useImansForm(schema, stateOf(props.programme));
const idempotencyKey = computed(() => `performance-programme-${form.id}`);

watch(open, (opened) => {
  if (opened) form.reset(stateOf(props.programme));
});

const preset = computed(() => (options.data?.presets ?? []).find(entry => entry.code === form.state.source) ?? null);
const sourceItems = computed(() => [
  { value: CUSTOM, label: t('huvela.performance.programmes.form.custom') },
  ...(options.data?.presets ?? []).map(entry => ({ value: entry.code, label: t(entry.labelKey) })),
]);
const templateItems = computed(() => (options.data?.templates ?? [])
  .filter(entry => !preset.value?.managerOnly || entry.relations.every(relation => relation === 'manager'))
  .map(entry => ({
    value: entry.id,
    label: entry.published ? localized(entry.name, locale.value) : t('huvela.performance.programmes.form.template_unpublished', { name: localized(entry.name, locale.value) }),
  })));
const anchorItems = computed(() => (options.data?.anchors ?? []).map(entry => ({ value: entry.code, label: t(entry.labelKey) })));
/** The stage dates shown: the preset's, or the form's own. */
const shownOffsets = computed<StageOffsets>(() => preset.value?.offsets ?? {
  opens: form.state.opens,
  answeringDue: form.state.answeringDue,
  answeringCutoff: form.state.answeringCutoff,
  conclusionDue: form.state.conclusionDue,
  releaseFrom: form.state.releaseFrom,
  releaseUntil: form.state.releaseUntil,
});
const offsetText = (stage: StageOffset) => {
  const value = shownOffsets.value[stage];
  if (value === 0) return t('huvela.performance.programmes.offsets.on_anchor');
  return value < 0
    ? t('huvela.performance.programmes.offsets.before', { count: -value }, -value)
    : t('huvela.performance.programmes.offsets.after', { count: value }, value);
};

function body(): ProgrammeBody {
  const kept = (props.programme?.rule.predicates ?? []).filter(predicate => predicate.kind !== 'legal_entity' && predicate.kind !== 'unit');
  const predicates: ProgrammePredicate[] = [...kept];
  if (form.state.legalEntityId) predicates.push({ kind: 'legal_entity', values: [form.state.legalEntityId] });
  if (form.state.unitId) predicates.push({ kind: 'unit', values: [form.state.unitId], descendants: form.state.descendants });
  const rule = {
    predicates,
    minDaysSinceAdmission: form.state.minDays > 0 ? form.state.minDays : null,
    include: props.programme?.rule.include ?? [],
    exclude: props.programme?.rule.exclude ?? [],
  };
  const fromPreset = preset.value !== null;
  return {
    name: form.state.name.trim(),
    templateId: form.state.templateId,
    rule,
    ...(fromPreset
      ? (editing.value ? {} : { preset: form.state.source })
      : {
          anchor: { kind: form.state.anchor, parameters: form.state.anchor === ADMISSION ? { months: form.state.months, days: form.state.days } : {} },
          offsets: shownOffsets.value,
        }),
  };
}

async function onSubmit(): Promise<void> {
  form.formError.value = null;
  const saved = editing.value
    ? await commands.change.run(body(), { expectedVersion: props.programme!.version })
    : await commands.create.run(body(), { idempotencyKey: idempotencyKey.value });
  if (!saved) {
    form.formError.value = (editing.value ? commands.change.message : commands.create.message) ?? null;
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
    :title="editing ? t('huvela.performance.programmes.form.edit_title') : t('huvela.performance.programmes.form.new_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.performance.programmes.form.save') : t('huvela.performance.programmes.form.create')"
    :loading="commands.create.pending || commands.change.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.performance.programmes.form.intro') }}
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
        v-if="!editing && sourceItems.length > 1"
        name="source"
        :label="t('huvela.performance.programmes.form.source')"
        :description="preset ? t(preset.descriptionKey) : t('huvela.performance.programmes.form.source_help')"
      >
        <USelect
          v-model="form.state.source"
          class="w-full"
          :items="sourceItems"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t('huvela.performance.programmes.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="templateId"
        :label="t('huvela.performance.programmes.template')"
        :description="preset?.managerOnly ? t('huvela.performance.programmes.form.manager_only') : t('huvela.performance.programmes.form.template_help')"
        required
      >
        <USelect
          v-model="form.state.templateId"
          class="w-full"
          :items="templateItems"
          :placeholder="t('huvela.performance.programmes.form.choose')"
        />
      </UFormField>
      <template v-if="!preset">
        <UFormField
          name="anchor"
          :label="t('huvela.performance.programmes.anchor')"
          :description="t('huvela.performance.programmes.form.anchor_help')"
          required
        >
          <USelect
            v-model="form.state.anchor"
            class="w-full"
            :items="anchorItems"
          />
        </UFormField>
        <div
          v-if="form.state.anchor === 'admission'"
          class="grid grid-cols-1 gap-4 @md:grid-cols-2"
        >
          <UFormField
            name="months"
            :label="t('huvela.performance.programmes.form.months')"
          >
            <UInputNumber
              v-model="form.state.months"
              class="w-full"
              :min="0"
              :max="120"
            />
          </UFormField>
          <UFormField
            name="days"
            :label="t('huvela.performance.programmes.form.days')"
          >
            <UInputNumber
              v-model="form.state.days"
              class="w-full"
              :min="0"
              :max="1460"
            />
          </UFormField>
        </div>
        <fieldset class="flex flex-col gap-4">
          <legend class="font-heading text-sm font-semibold text-highlighted">
            {{ t('huvela.performance.programmes.form.offsets') }}
          </legend>
          <p class="text-sm text-muted">
            {{ t('huvela.performance.programmes.form.offsets_help') }}
          </p>
          <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
            <UFormField
              v-for="stage in STAGE_OFFSETS"
              :key="stage"
              :name="stage"
              :label="t(`huvela.performance.programmes.offsets.${stage}`)"
              :hint="offsetText(stage)"
            >
              <UInputNumber
                v-model="form.state[stage]"
                class="w-full"
                :min="-730"
                :max="730"
              />
            </UFormField>
          </div>
        </fieldset>
      </template>
      <section
        v-else
        class="flex flex-col gap-2 rounded-md border border-default p-4"
      >
        <h3 class="font-heading text-sm font-semibold text-highlighted">
          {{ t('huvela.performance.programmes.form.preset_dates', { anchor: t(`huvela.performance.anchors.${preset.anchor.kind}`) }) }}
        </h3>
        <dl class="grid grid-cols-1 gap-1 text-sm @md:grid-cols-2">
          <div
            v-for="stage in STAGE_OFFSETS"
            :key="stage"
            class="flex flex-col"
          >
            <dt class="text-muted">
              {{ t(`huvela.performance.programmes.offsets.${stage}`) }}
            </dt>
            <dd class="text-default">
              {{ offsetText(stage) }}
            </dd>
          </div>
        </dl>
      </section>
      <StructurePicker
        :model-value="form.state.legalEntityId ?? undefined"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.performance.cycles.legal_entity')"
        :none-label="t('huvela.performance.cycles.any_legal_entity')"
        @update:model-value="form.state.legalEntityId = $event || null"
      />
      <UFormField
        name="unitId"
        :label="t('huvela.performance.cycles.unit')"
        :hint="t('huvela.performance.form.optional')"
      >
        <UnitPicker
          v-model="form.state.unitId"
          name="unitId"
          :legal-entity-id="form.state.legalEntityId"
          clearable
        />
      </UFormField>
      <USwitch
        v-if="form.state.unitId"
        v-model="form.state.descendants"
        :label="t('huvela.performance.cycles.descendants')"
      />
      <UFormField
        name="minDays"
        :label="t('huvela.performance.programmes.form.min_days')"
        :description="t('huvela.performance.programmes.form.min_days_help')"
      >
        <UInputNumber
          v-model="form.state.minDays"
          class="w-full"
          :min="0"
          :max="3650"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
