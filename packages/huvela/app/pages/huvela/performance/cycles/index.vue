<script setup lang="ts">
/**
 * Talent › Review cycles (`/huvela/performance/cycles`): every cycle with its template, period,
 * state and progress, and the way to a new one (the launch wizard, for holders of
 * `huvela.performance.manage`), and to the Review Programmes that generate a cycle per anchor month
 * (for holders of `huvela.performance.configure`).
 */
import { computed } from 'vue';
import { type CycleView, localized, useCycles } from '../../../../areas/performance';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.performance.nav.overview', to: '/huvela/performance' }, { labelKey: 'huvela.performance.nav.cycles' }],
  permission: 'huvela.performance.view',
});

const { t, locale } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const cycles = useCycles();
const canManage = computed(() => session.can('huvela.performance.manage'));
const canConfigure = computed(() => session.can('huvela.performance.configure'));

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.performance.cycles.name') },
  { accessorKey: 'template', header: t('huvela.performance.cycles.template') },
  { accessorKey: 'period', header: t('huvela.performance.cycles.period') },
  { accessorKey: 'state', header: t('huvela.performance.cycles.state') },
  { accessorKey: 'progress', header: t('huvela.performance.cycles.progress') },
]);
const period = (cycle: CycleView) => `${format.date(cycle.period.from)} – ${format.date(cycle.period.to)}`;
const progress = (cycle: CycleView) => t('huvela.performance.cycles.released_of', { released: cycle.counts.released ?? 0, total: cycle.total });
</script>

<template>
  <ImansPage
    id="huvela-performance-cycles"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-calendar-range"
        :title="t('huvela.performance.nav.cycles')"
        :description="t('huvela.performance.nav.cycles_description')"
      />
    </template>
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap gap-3">
        <UButton
          v-if="canManage"
          icon="i-lucide-plus"
          :label="t('huvela.performance.cycles.new')"
          to="/huvela/performance/cycles/new"
        />
        <UButton
          v-if="canConfigure"
          color="neutral"
          variant="outline"
          icon="i-lucide-repeat"
          :label="t('huvela.performance.nav.programmes')"
          to="/huvela/performance/programmes"
        />
      </div>
      <HuvelaRegion
        :query="cycles"
        :empty="{ icon: 'i-lucide-calendar-range', title: t('huvela.performance.cycles.empty.title'), description: t('huvela.performance.cycles.empty.description') }"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data"
            :caption="t('huvela.performance.nav.cycles')"
          >
            <template #table>
              <UTable
                :data="[...data]"
                :columns="columns"
                :caption="t('huvela.performance.nav.cycles')"
              >
                <template #name-cell="{ row }">
                  <NuxtLink
                    :to="`/huvela/performance/cycles/${row.original.id}`"
                    class="font-medium text-highlighted hover:underline"
                  >
                    {{ row.original.name }}
                  </NuxtLink>
                </template>
                <template #template-cell="{ row }">
                  {{ localized(row.original.template.name, locale) }}
                </template>
                <template #period-cell="{ row }">
                  {{ period(row.original) }}
                </template>
                <template #state-cell="{ row }">
                  <UBadge
                    color="neutral"
                    variant="subtle"
                    :label="t(`huvela.performance.cycle_states.${row.original.state}`)"
                  />
                </template>
                <template #progress-cell="{ row }">
                  {{ progress(row.original) }}
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <NuxtLink
                :to="`/huvela/performance/cycles/${row.id}`"
                class="flex min-h-16 flex-col gap-1 py-3"
              >
                <span class="font-medium text-highlighted">{{ row.name }}</span>
                <span class="text-sm text-muted">{{ localized(row.template.name, locale) }} · {{ period(row) }}</span>
                <span class="text-sm text-muted">{{ t(`huvela.performance.cycle_states.${row.state}`) }} · {{ progress(row) }}</span>
              </NuxtLink>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
