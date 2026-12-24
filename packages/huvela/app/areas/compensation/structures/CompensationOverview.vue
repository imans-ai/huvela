<script setup lang="ts">
/**
 * The Compensation overview body (`/huvela/compensation`): what job architecture and pay guidance
 * the Organization has set up, each step with a link, and the states the log asks for: no structure
 * ("ranges are not set up; reviews, floors and cost still work") and pay not recorded; then, once
 * ranges are set up, the worklists of people below their range minimum or outside their range
 * (`PayWorklists`).
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import PayWorklists from './PayWorklists.vue';
import { useArchitectureStatus } from './queries';

const { t } = useI18n();
const status = useArchitectureStatus();

const steps = computed(() => {
  const data = status.data;
  if (!data) return [];
  return [
    { id: 'families', done: data.families > 0, to: '/huvela/org/job-families', label: t('huvela.compensation.overview.steps.families', { count: data.families }, data.families) },
    { id: 'levels', done: data.levels > 0, to: '/huvela/org/job-levels', label: t('huvela.compensation.overview.steps.levels', { count: data.levels }, data.levels) },
    { id: 'grades', done: data.grades > 0, to: '/huvela/compensation/grades', label: t('huvela.compensation.overview.steps.grades', { count: data.grades }, data.grades) },
    { id: 'mappings', done: data.mappedJobs > 0, to: '/huvela/compensation/grades', label: t('huvela.compensation.overview.steps.mappings', { mapped: data.mappedJobs, jobs: data.jobs }) },
    { id: 'structures', done: data.publishedStructures > 0, to: '/huvela/compensation/structures', label: t('huvela.compensation.overview.steps.structures', { count: data.publishedStructures }, data.publishedStructures) },
  ];
});
</script>

<template>
  <HuvelaRegion :query="status">
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <UAlert
          v-if="!data.rangesReady"
          icon="i-lucide-ruler"
          color="neutral"
          variant="subtle"
          :title="t('huvela.compensation.overview.no_ranges.title')"
          :description="t('huvela.compensation.overview.no_ranges.description')"
        />
        <UAlert
          v-if="data.pay === 'unsupported'"
          icon="i-lucide-wallet"
          color="neutral"
          variant="subtle"
          :title="t('huvela.compensation.overview.pay_unsupported.title')"
          :description="t('huvela.compensation.overview.pay_unsupported.description')"
        />
        <section>
          <ImansSectionHeader
            :title="t('huvela.compensation.overview.setup.title')"
            :description="t('huvela.compensation.overview.setup.description')"
            :level="2"
          />
          <ul class="flex flex-col divide-y divide-default rounded-md border border-default">
            <li
              v-for="step in steps"
              :key="step.id"
            >
              <NuxtLink
                :to="step.to"
                class="flex min-h-16 items-center gap-3 p-3"
              >
                <UIcon
                  :name="step.done ? 'i-lucide-circle-check' : 'i-lucide-circle'"
                  :class="step.done ? 'text-success' : 'text-muted'"
                  class="size-5 shrink-0"
                />
                <span class="flex-1 text-default">{{ step.label }}</span>
                <UIcon
                  name="i-lucide-chevron-right"
                  class="size-5 text-muted"
                />
              </NuxtLink>
            </li>
          </ul>
        </section>
        <PayWorklists v-if="data.rangesReady" />
      </div>
    </template>
  </HuvelaRegion>
</template>
