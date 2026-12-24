<script setup lang="ts">
/**
 * Talent › Performance overview (`/huvela/performance`): the cycles that are running, each with its
 * progress by stage and what needs attention (reviews waiting for a Conclusion, results ready to
 * release), and the way to the cycles and templates.
 */
import { computed } from 'vue';
import { localized, useCycles } from '../../../areas/performance';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.performance.nav.overview' }],
  permission: 'huvela.performance.view',
});

const { t, locale } = useI18n();
const format = useTimeFormat();
const cycles = useCycles();
const running = computed(() => (cycles.data ?? []).filter(cycle => cycle.state === 'running'));
</script>

<template>
  <ImansPage
    id="huvela-performance-overview"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-star"
        :title="t('huvela.performance.nav.overview')"
        :description="t('huvela.performance.nav.overview_description')"
      />
    </template>
    <div class="flex flex-col gap-6">
      <div class="flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-calendar-range"
          :label="t('huvela.performance.nav.cycles')"
          to="/huvela/performance/cycles"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-file-text"
          :label="t('huvela.performance.nav.templates')"
          to="/huvela/performance/templates"
        />
      </div>
      <HuvelaRegion
        :query="cycles"
        :empty="{ icon: 'i-lucide-star', title: t('huvela.performance.overview.empty.title'), description: t('huvela.performance.overview.empty.description') }"
      >
        <template #default>
          <p
            v-if="running.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.performance.overview.none_running') }}
          </p>
          <ul
            v-else
            role="list"
            class="grid grid-cols-1 gap-4 @3xl:grid-cols-2"
          >
            <li
              v-for="cycle in running"
              :key="cycle.id"
            >
              <NuxtLink
                :to="`/huvela/performance/cycles/${cycle.id}`"
                class="flex min-h-16 flex-col gap-2 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors"
              >
                <span class="font-heading text-base font-medium text-highlighted">{{ cycle.name }}</span>
                <span class="text-sm text-muted">{{ localized(cycle.template.name, locale) }} · {{ t('huvela.performance.overview.answering_due', { date: format.date(cycle.schedule.answeringDue) }) }}</span>
                <UProgress
                  :model-value="cycle.counts.released ?? 0"
                  :max="Math.max(1, cycle.total)"
                  :aria-label="t('huvela.performance.cycles.released_of', { released: cycle.counts.released ?? 0, total: cycle.total })"
                />
                <span class="text-sm text-default">{{ t('huvela.performance.cycles.released_of', { released: cycle.counts.released ?? 0, total: cycle.total }) }}</span>
                <span class="flex flex-wrap gap-2">
                  <UBadge
                    v-if="cycle.counts.collecting"
                    color="neutral"
                    variant="outline"
                    :label="t('huvela.performance.overview.collecting', { count: cycle.counts.collecting })"
                  />
                  <UBadge
                    v-if="cycle.counts.concluding"
                    color="warning"
                    variant="outline"
                    :label="t('huvela.performance.overview.concluding', { count: cycle.counts.concluding })"
                  />
                  <UBadge
                    v-if="cycle.counts.ready"
                    color="info"
                    variant="outline"
                    :label="t('huvela.performance.overview.ready', { count: cycle.counts.ready })"
                  />
                </span>
              </NuxtLink>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
