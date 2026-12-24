<script setup lang="ts">
/**
 * One Review Template (`/huvela/performance/templates/[id]`): the
 * draft's sections and options, what keeps it from being published, the preview of the form each
 * Relation would answer, the publish action (a new immutable version) and the versions published so
 * far. The draft's options (name, Rating Scale, second-level approval of the Conclusion, how
 * results are released) are edited here; the sections come from the preset the template started
 * from.
 */
import { computed, reactive, ref, watch } from 'vue';
import {
  FormPreview, type Relation, useTalentDefinitions, localized, useFormPreview, useRatingScales, useTemplate, useTemplateCommands,
} from '../../../../areas/performance';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.performance.nav.overview', to: '/huvela/performance' }, { labelKey: 'huvela.performance.nav.templates', to: '/huvela/performance/templates' }, { labelKey: 'huvela.performance.breadcrumbs.template' }],
  permission: 'huvela.performance.configure',
});

const { t, locale } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const templateId = computed(() => String(route.params.id));
const view = useTemplate(templateId);
const scales = useRatingScales();
const talent = useTalentDefinitions();
const commands = useTemplateCommands(templateId);
const relation = ref<Relation>('self');
const preview = useFormPreview(templateId, relation);

const options = reactive({ name: '', ratingScaleId: '', conclusionApproval: false, releaseMode: 'manager_within_window' as 'manager_within_window' | 'all_at_once' });
const saveError = ref<string | null>(null);
const calibration = ref<'required' | 'optional'>('optional');
const potentialScale = ref('none');
const matrix = ref('none');

watch(() => view.data, (data) => {
  if (!data) return;
  options.name = localized(data.draft.name, locale.value);
  options.ratingScaleId = data.draft.definition.ratingScaleId ?? '';
  options.conclusionApproval = data.draft.definition.conclusionApproval;
  options.releaseMode = data.draft.definition.releaseMode;
  calibration.value = data.draft.definition.calibration ?? 'optional';
  potentialScale.value = data.draft.definition.potentialScaleId ?? 'none';
  matrix.value = data.draft.definition.matrixId ?? 'none';
  if (!data.draft.definition.relations.includes(relation.value)) relation.value = data.draft.definition.relations[0] ?? 'manager';
}, { immediate: true });

const rated = computed(() => view.data?.draft.definition.sections.some(section => section.instrument === 'overall') ?? false);
const scaleItems = computed(() => (scales.data ?? []).map(scale => ({ value: scale.id, label: `${localized(scale.name, locale.value)} · ${t('huvela.performance.scales.version', { family: scale.family, number: scale.number })}` })));
const releaseItems = computed(() => (['manager_within_window', 'all_at_once'] as const).map(value => ({ value, label: t(`huvela.performance.templates.release_modes.${value}`) })));
const relationItems = computed(() => (view.data?.draft.definition.relations ?? []).map(value => ({ value, label: t(`huvela.performance.relations.${value}`) })));
const canPublish = computed(() => !!view.data && view.data.problems.length === 0 && (view.data.unpublishedChanges || !view.data.current));
const talentItems = (values = talent.data?.scales) => [{ value: 'none', label: t('huvela.performance.calibration.none') }, ...(values ?? []).map(value => ({ value: value.id, label: localized(value.name, locale.value) }))];
const defaultPotential = () => ({ id: 'potential', instrument: 'potential' as const, title: { [locale.value]: t('huvela.performance.calibration.potential') },
  items: ['agility', 'scope', 'drive'].map(id => ({ id, text: { [locale.value]: t(`huvela.performance.calibration.items.${id}`) } })),
});

async function saveOptions(): Promise<void> {
  const data = view.data;
  if (!data) return;
  saveError.value = null;
  const changed = await commands.change.run({
    code: data.code,
    name: { ...data.draft.name, [locale.value]: options.name.trim() },
    description: data.draft.description,
    definition: {
      ...data.draft.definition,
      ratingScaleId: rated.value && options.ratingScaleId !== '' ? options.ratingScaleId : null,
      conclusionApproval: options.conclusionApproval,
      releaseMode: options.releaseMode,
      calibration: rated.value ? calibration.value : undefined,
      potentialScaleId: potentialScale.value !== 'none' ? potentialScale.value : undefined,
      matrixId: potentialScale.value !== 'none' && matrix.value !== 'none' ? matrix.value : undefined,
      sections: potentialScale.value === 'none'
        ? data.draft.definition.sections.filter(section => section.instrument !== 'potential')
        : data.draft.definition.sections.some(section => section.instrument === 'potential') ? data.draft.definition.sections : [...data.draft.definition.sections, defaultPotential()],
    },
  }, { expectedVersion: data.version });
  if (!changed) {
    saveError.value = commands.change.message ?? null;
    return;
  }
  toast.add({ title: t('huvela.performance.templates.saved'), color: 'success' });
  await Promise.all([view.refresh(), preview.refresh()]);
}

async function publish(): Promise<void> {
  const data = view.data;
  if (!data) return;
  const confirmed = await confirm({
    title: t('huvela.performance.templates.publish_confirm_title', { name: localized(data.draft.name, locale.value) }),
    description: t('huvela.performance.templates.publish_confirm_description'),
    confirmLabel: t('huvela.performance.templates.publish'),
  });
  if (!confirmed) return;
  const published = await commands.publish.run({}, { expectedVersion: data.version });
  if (!published) {
    toast.add({ title: commands.publish.message ?? '', color: 'error' });
    return;
  }
  toast.add({ title: t('huvela.performance.templates.published', { number: published.current?.number ?? 1 }), color: 'success' });
  await view.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-performance-template"
    width="semi"
    :title="view.data ? localized(view.data.draft.name, locale) : undefined"
  >
    <HuvelaRegion :query="view">
      <template #default="{ data }">
        <div class="flex flex-col gap-8">
          <section class="flex flex-col gap-3">
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                color="neutral"
                variant="subtle"
                :label="t(`huvela.performance.template_states.${data.state}`)"
              />
              <UBadge
                v-if="data.current"
                color="neutral"
                variant="outline"
                :label="t('huvela.performance.templates.version_number', { number: data.current.number })"
              />
              <UBadge
                v-if="data.unpublishedChanges && data.current"
                color="warning"
                variant="outline"
                :label="t('huvela.performance.templates.unpublished_changes')"
              />
            </div>
            <p class="text-sm text-muted">
              {{ t('huvela.performance.templates.code_is', { code: data.code }) }} · {{ data.draft.definition.relations.map((value) => t(`huvela.performance.relations.${value}`)).join(', ') }}
            </p>
            <UAlert
              v-if="data.problems.length > 0"
              color="warning"
              variant="subtle"
              icon="i-lucide-triangle-alert"
              :title="t('huvela.performance.templates.problems_title', { count: data.problems.length })"
            >
              <template #description>
                <ul class="list-disc ps-4">
                  <li
                    v-for="(problem, index) in data.problems"
                    :key="index"
                  >
                    {{ t(`huvela.performance.problems.${problem.message}`) }}
                  </li>
                </ul>
              </template>
            </UAlert>
            <UButton
              class="min-h-11 self-start"
              icon="i-lucide-badge-check"
              :disabled="!canPublish"
              :loading="commands.publish.pending"
              :label="t('huvela.performance.templates.publish')"
              @click="publish"
            />
          </section>

          <section class="flex flex-col gap-4">
            <h2 class="font-heading text-lg font-semibold text-highlighted">
              {{ t('huvela.performance.templates.options') }}
            </h2>
            <UFormField
              name="name"
              :label="t('huvela.performance.templates.name')"
              required
            >
              <UInput
                v-model="options.name"
                class="w-full"
              />
            </UFormField>
            <UFormField
              v-if="rated"
              name="ratingScaleId"
              :label="t('huvela.performance.templates.rating_scale')"
              required
            >
              <USelect
                v-model="options.ratingScaleId"
                class="w-full"
                :items="scaleItems"
                :placeholder="t('huvela.performance.conclusion.choose')"
              />
            </UFormField>
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('huvela.performance.templates.development_only') }}
            </p>
            <UFormField
              name="releaseMode"
              :label="t('huvela.performance.templates.release_mode')"
            >
              <USelect
                v-model="options.releaseMode"
                class="w-full"
                :items="releaseItems"
              />
            </UFormField>
            <template v-if="rated">
              <UFormField :label="t('huvela.performance.calibration.title')">
                <USelect
                  v-model="calibration"
                  :items="[{ value: 'optional', label: t('huvela.performance.calibration.optional') }, { value: 'required', label: t('huvela.performance.calibration.required') }]"
                />
              </UFormField>
              <UFormField :label="t('huvela.performance.calibration.potential')">
                <USelect
                  v-model="potentialScale"
                  :items="talentItems()"
                />
              </UFormField>
              <UFormField
                v-if="potentialScale !== 'none'"
                :label="t('huvela.performance.nav.talent')"
              >
                <USelect
                  v-model="matrix"
                  :items="talentItems(talent.data?.matrices ?? [])"
                />
              </UFormField>
            </template>
            <USwitch
              v-model="options.conclusionApproval"
              :label="t('huvela.performance.templates.conclusion_approval')"
              :description="t('huvela.performance.templates.conclusion_approval_help')"
            />
            <ImansFormError :message="saveError" />
            <UButton
              class="min-h-11 self-start"
              color="neutral"
              variant="outline"
              icon="i-lucide-save"
              :loading="commands.change.pending"
              :label="t('huvela.performance.templates.save')"
              @click="saveOptions"
            />
          </section>

          <section class="flex flex-col gap-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h2 class="font-heading text-lg font-semibold text-highlighted">
                {{ t('huvela.performance.templates.preview.heading') }}
              </h2>
              <USelect
                v-model="relation"
                :items="relationItems"
                :aria-label="t('huvela.performance.templates.preview.relation')"
              />
            </div>
            <HuvelaRegion :query="preview">
              <template #default="{ data: form }">
                <FormPreview
                  v-if="form"
                  :form="form"
                />
                <p
                  v-else
                  class="text-sm text-muted"
                >
                  {{ t('huvela.performance.templates.preview.nothing') }}
                </p>
              </template>
            </HuvelaRegion>
          </section>

          <section
            v-if="data.versions.length > 0"
            class="flex flex-col gap-3"
          >
            <h2 class="font-heading text-lg font-semibold text-highlighted">
              {{ t('huvela.performance.templates.versions') }}
            </h2>
            <ol class="flex flex-col gap-2">
              <li
                v-for="version in data.versions"
                :key="version.id"
                class="text-sm text-default"
              >
                {{ t('huvela.performance.templates.version_number', { number: version.number }) }} · {{ format.instant(version.publishedAt) }}
              </li>
            </ol>
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
