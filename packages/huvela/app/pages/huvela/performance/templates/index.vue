<script setup lang="ts">
/**
 * Talent › Review templates (`/huvela/performance/templates`): every template with its state and
 * the version in force, a new template from a shipped preset, and the Rating Scales with their
 * labels and the way to publish one.
 */
import { computed, ref } from 'vue';
import { NewTemplateForm, RatingScaleForm, type TemplateRowView, localized, useRatingScales, useTemplates } from '../../../../areas/performance';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.performance.nav.overview', to: '/huvela/performance' }, { labelKey: 'huvela.performance.nav.templates' }],
  permission: 'huvela.performance.configure',
});

const { t, locale } = useI18n();
const templates = useTemplates();
const scales = useRatingScales();
const creating = ref(false);
const publishingScale = ref(false);

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.performance.templates.name') },
  { accessorKey: 'state', header: t('huvela.performance.cycles.state') },
  { accessorKey: 'version', header: t('huvela.performance.templates.version') },
]);
const versionOf = (row: TemplateRowView) => (row.currentVersion
  ? t('huvela.performance.templates.version_number', { number: row.currentVersion.number })
  : t('huvela.performance.templates.never_published'));
</script>

<template>
  <ImansPage
    id="huvela-performance-templates"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-file-text"
        :title="t('huvela.performance.nav.templates')"
        :description="t('huvela.performance.nav.templates_description')"
      />
    </template>
    <div class="flex flex-col gap-8">
      <section class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-heading text-lg font-semibold text-highlighted">
            {{ t('huvela.performance.templates.heading') }}
          </h2>
          <UButton
            icon="i-lucide-plus"
            :label="t('huvela.performance.templates.new')"
            @click="creating = true"
          />
        </div>
        <HuvelaRegion
          :query="templates"
          :empty="{ icon: 'i-lucide-file-text', title: t('huvela.performance.templates.empty.title'), description: t('huvela.performance.templates.empty.description') }"
        >
          <template #default="{ data }">
            <HuvelaTable
              :data="data"
              :caption="t('huvela.performance.templates.heading')"
            >
              <template #table>
                <UTable
                  :data="[...data]"
                  :columns="columns"
                  :caption="t('huvela.performance.templates.heading')"
                >
                  <template #name-cell="{ row }">
                    <NuxtLink
                      :to="`/huvela/performance/templates/${row.original.id}`"
                      class="font-medium text-highlighted hover:underline"
                    >
                      {{ localized(row.original.name, locale) }}
                    </NuxtLink>
                  </template>
                  <template #state-cell="{ row }">
                    <span class="flex flex-wrap gap-1">
                      <UBadge
                        color="neutral"
                        variant="subtle"
                        :label="t(`huvela.performance.template_states.${row.original.state}`)"
                      />
                      <UBadge
                        v-if="row.original.unpublishedChanges && row.original.currentVersion"
                        color="warning"
                        variant="outline"
                        :label="t('huvela.performance.templates.unpublished_changes')"
                      />
                    </span>
                  </template>
                  <template #version-cell="{ row }">
                    {{ versionOf(row.original) }}
                  </template>
                </UTable>
              </template>
              <template #card="{ row }">
                <NuxtLink
                  :to="`/huvela/performance/templates/${row.id}`"
                  class="flex min-h-16 flex-col gap-1 py-3"
                >
                  <span class="font-medium text-highlighted">{{ localized(row.name, locale) }}</span>
                  <span class="text-sm text-muted">{{ t(`huvela.performance.template_states.${row.state}`) }} · {{ versionOf(row) }}</span>
                </NuxtLink>
              </template>
            </HuvelaTable>
          </template>
        </HuvelaRegion>
      </section>

      <section class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-heading text-lg font-semibold text-highlighted">
            {{ t('huvela.performance.scales.heading') }}
          </h2>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-plus"
            :label="t('huvela.performance.scales.new')"
            @click="publishingScale = true"
          />
        </div>
        <HuvelaRegion
          :query="scales"
          :empty="{ icon: 'i-lucide-ruler', title: t('huvela.performance.scales.empty.title'), description: t('huvela.performance.scales.empty.description') }"
        >
          <template #default="{ data }">
            <ul
              role="list"
              class="grid grid-cols-1 gap-3 @3xl:grid-cols-2"
            >
              <li
                v-for="scale in data"
                :key="scale.id"
                class="flex flex-col gap-2 rounded-md border border-default bg-default p-4"
              >
                <span class="font-medium text-highlighted">{{ localized(scale.name, locale) }}</span>
                <span class="text-sm text-muted">
                  {{ t('huvela.performance.scales.version', { family: scale.family, number: scale.number }) }}
                  <template v-if="scale.comparableWithPrevious">
                    · {{ t('huvela.performance.scales.comparable_short') }}
                  </template>
                </span>
                <ol class="flex flex-col gap-1">
                  <li
                    v-for="label in scale.labels"
                    :key="label.code"
                    class="text-sm text-default"
                  >
                    {{ localized(label.name, locale) }} · {{ t('huvela.performance.scales.from', { from: label.from }) }}
                  </li>
                </ol>
              </li>
            </ul>
          </template>
        </HuvelaRegion>
      </section>
    </div>
    <NewTemplateForm
      v-model:open="creating"
      @created="(id) => navigateTo(`/huvela/performance/templates/${id}`)"
    />
    <RatingScaleForm
      v-model:open="publishingScale"
      @published="scales.refresh()"
    />
  </ImansPage>
</template>
