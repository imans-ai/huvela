<script setup lang="ts">
/**
 * The launch wizard of a calendar Review Cycle (`/huvela/performance/cycles/new`): the template,
 * the assessment period and the stage dates, then who takes part (a Legal Entity, a unit with or
 * without the units below it, admitted on or before a date), the population preview with its
 * warnings and reasons, and the launch. The launch sends the preview's hash, so a population that
 * changed since the preview is refused and previewed again. The cycle can also be kept as a draft.
 */
import { computed, reactive, ref, watch } from 'vue';
import { type CyclePredicate, type EligibilityRule, type PopulationPreview, PopulationList, localized, useCycleCommands, useLaunchTemplates } from '../../../../areas/performance';
import { UnitPicker } from '../../../../areas/org';
import { StructurePicker } from '../../../../kernel/structure';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.performance.nav.overview', to: '/huvela/performance' }, { labelKey: 'huvela.performance.nav.cycles', to: '/huvela/performance/cycles' }, { labelKey: 'huvela.performance.breadcrumbs.new_cycle' }],
  permission: 'huvela.performance.manage',
});

const { t, locale } = useI18n();
const templates = useLaunchTemplates();
const createdId = ref('');
const commands = useCycleCommands(createdId);

const today = new Date().toISOString().slice(0, 10);
const lastYear = Number(today.slice(0, 4)) - 1;

const state = reactive({
  name: '',
  templateVersionId: '',
  from: `${lastYear}-01-01`,
  to: `${lastYear}-12-31`,
  referenceDate: today,
  answeringDue: '',
  conclusionDue: '',
  releaseFrom: '',
  releaseUntil: '',
  legalEntityId: null as string | null,
  unitId: null as string | null,
  descendants: true,
  admittedOnOrBefore: '',
});

const preview = ref<PopulationPreview | null>(null);
const failure = ref<string | null>(null);
const launching = ref(false);

const templateItems = computed(() => (templates.data ?? []).map(row => ({ value: row.currentVersion!.id, label: localized(row.name, locale.value) })));

const rule = computed<EligibilityRule>(() => {
  const predicates: CyclePredicate[] = [];
  if (state.legalEntityId) predicates.push({ kind: 'legal_entity', values: [state.legalEntityId] });
  if (state.unitId) predicates.push({ kind: 'unit', values: [state.unitId], descendants: state.descendants });
  return { predicates, admittedOnOrBefore: state.admittedOnOrBefore === '' ? null : state.admittedOnOrBefore };
});

watch(() => [rule.value, state.referenceDate], () => {
  preview.value = null;
}, { deep: true });

const ready = computed(() => state.name.trim() !== '' && state.templateVersionId !== '' && state.answeringDue !== '' && state.conclusionDue !== '' && state.releaseFrom !== '' && state.releaseUntil !== '');

async function runPreview(): Promise<void> {
  failure.value = null;
  const found = await commands.preview.run({ rule: rule.value, referenceDate: state.referenceDate });
  if (!found) {
    failure.value = commands.preview.message ?? null;
    return;
  }
  preview.value = found;
}

async function save(launch: boolean): Promise<void> {
  failure.value = null;
  launching.value = true;
  try {
    const draft = await commands.create.run({
      name: state.name.trim(),
      templateVersionId: state.templateVersionId,
      period: { from: state.from, to: state.to },
      referenceDate: state.referenceDate,
      schedule: { answeringDue: state.answeringDue, conclusionDue: state.conclusionDue, releaseFrom: state.releaseFrom, releaseUntil: state.releaseUntil },
      rule: rule.value,
    }, { idempotencyKey: `performance-cycle-${state.referenceDate}-${state.name}` });
    if (!draft) {
      failure.value = commands.create.message ?? null;
      return;
    }
    createdId.value = draft.id;
    if (launch && preview.value) {
      const launched = await commands.launch.run({ previewHash: preview.value.hash }, { expectedVersion: draft.version });
      if (!launched) {
        failure.value = commands.launch.message ?? null;
        return;
      }
    }
    await navigateTo(`/huvela/performance/cycles/${draft.id}`);
  }
  finally {
    launching.value = false;
  }
}
</script>

<template>
  <ImansPage
    id="huvela-performance-cycle-new"
    width="compact"
    :heading="t('huvela.performance.cycles.new_heading')"
    :description="t('huvela.performance.cycles.new_description')"
  >
    <div class="flex flex-col gap-8">
      <section class="flex flex-col gap-4">
        <h2 class="font-heading text-lg font-semibold text-highlighted">
          {{ t('huvela.performance.cycles.step_template') }}
        </h2>
        <UFormField
          name="name"
          :label="t('huvela.performance.cycles.name')"
          required
        >
          <UInput
            v-model="state.name"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="templateVersionId"
          :label="t('huvela.performance.cycles.template')"
          required
        >
          <USelect
            v-model="state.templateVersionId"
            class="w-full"
            :items="templateItems"
            :placeholder="t('huvela.performance.conclusion.choose')"
          />
        </UFormField>
        <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
          <UFormField
            name="from"
            :label="t('huvela.performance.cycles.period_from')"
            required
          >
            <UInput
              v-model="state.from"
              type="date"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="to"
            :label="t('huvela.performance.cycles.period_to')"
            required
          >
            <UInput
              v-model="state.to"
              type="date"
              class="w-full"
            />
          </UFormField>
        </div>
      </section>

      <section class="flex flex-col gap-4">
        <h2 class="font-heading text-lg font-semibold text-highlighted">
          {{ t('huvela.performance.cycles.step_dates') }}
        </h2>
        <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
          <UFormField
            name="answeringDue"
            :label="t('huvela.performance.cycles.answering_due')"
            :description="t('huvela.performance.cycles.answering_due_help')"
            required
          >
            <UInput
              v-model="state.answeringDue"
              type="date"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="conclusionDue"
            :label="t('huvela.performance.cycles.conclusion_due')"
            required
          >
            <UInput
              v-model="state.conclusionDue"
              type="date"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="releaseFrom"
            :label="t('huvela.performance.cycles.release_from')"
            required
          >
            <UInput
              v-model="state.releaseFrom"
              type="date"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="releaseUntil"
            :label="t('huvela.performance.cycles.release_until')"
            required
          >
            <UInput
              v-model="state.releaseUntil"
              type="date"
              class="w-full"
            />
          </UFormField>
        </div>
      </section>

      <section class="flex flex-col gap-4">
        <h2 class="font-heading text-lg font-semibold text-highlighted">
          {{ t('huvela.performance.cycles.step_population') }}
        </h2>
        <StructurePicker
          :model-value="state.legalEntityId ?? undefined"
          kind="legal_entity"
          name="legalEntityId"
          :label="t('huvela.performance.cycles.legal_entity')"
          :none-label="t('huvela.performance.cycles.any_legal_entity')"
          @update:model-value="state.legalEntityId = $event || null"
        />
        <UFormField
          name="unitId"
          :label="t('huvela.performance.cycles.unit')"
          :hint="t('huvela.performance.form.optional')"
        >
          <UnitPicker
            v-model="state.unitId"
            name="unitId"
            :on="state.referenceDate"
            :legal-entity-id="state.legalEntityId"
            clearable
          />
        </UFormField>
        <USwitch
          v-if="state.unitId"
          v-model="state.descendants"
          :label="t('huvela.performance.cycles.descendants')"
        />
        <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
          <UFormField
            name="referenceDate"
            :label="t('huvela.performance.cycles.reference_date')"
            :description="t('huvela.performance.cycles.reference_date_help')"
            required
          >
            <UInput
              v-model="state.referenceDate"
              type="date"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="admittedOnOrBefore"
            :label="t('huvela.performance.cycles.admitted_on_or_before')"
            :hint="t('huvela.performance.form.optional')"
          >
            <UInput
              v-model="state.admittedOnOrBefore"
              type="date"
              class="w-full"
            />
          </UFormField>
        </div>
        <UButton
          class="self-start"
          color="neutral"
          variant="outline"
          icon="i-lucide-users"
          :loading="commands.preview.pending"
          :label="t('huvela.performance.cycles.preview')"
          @click="runPreview"
        />
        <PopulationList
          v-if="preview"
          :preview="preview"
        />
      </section>

      <ImansFormError :message="failure" />
      <div class="flex flex-col gap-2 @md:flex-row">
        <UButton
          class="min-h-11 justify-center"
          icon="i-lucide-rocket"
          :disabled="!ready || !preview || preview.counts.included === 0"
          :loading="launching"
          :label="t('huvela.performance.cycles.launch')"
          @click="save(true)"
        />
        <UButton
          class="min-h-11 justify-center"
          color="neutral"
          variant="outline"
          :disabled="!ready"
          :loading="launching"
          :label="t('huvela.performance.cycles.save_draft')"
          @click="save(false)"
        />
      </div>
    </div>
  </ImansPage>
</template>
