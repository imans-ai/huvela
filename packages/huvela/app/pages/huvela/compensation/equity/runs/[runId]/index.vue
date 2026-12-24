<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../../../../kernel/screens';
/**
 * One Equity Run, its assessments and simulation (`/huvela/compensation/equity/runs/[runId]`).
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.equity', to: '/huvela/compensation/equity' }, { labelKey: 'huvela.compensation.breadcrumbs.equity_run' }],
  permission: 'huvela.pay_equity.view',
});

const { t } = useI18n();
const route = useRoute();
const run = useHuvelaQuery<{ snapshot: { cells: readonly { group: string | null; band: string | null; state: string; meanGap: string | null; medianGap: string | null }[] } }>(
  () => `/api/huvela/ui/compensation/equity/runs/${encodeURIComponent(String(route.params.runId))}`,
);
</script>

<template>
  <ImansPage
    id="huvela-compensation-equity-run"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-scale"
        :title="t('huvela.compensation.nav.equity')"
        :description="t('huvela.compensation.equity.indicator')"
      />
    </template>
    <HuvelaRegion :query="run">
      <template #default="{ data }">
        <ul class="grid gap-4 @3xl:grid-cols-2">
          <li
            v-for="cell in data.snapshot.cells"
            :key="JSON.stringify([cell.group, cell.band])"
            class="min-h-16 space-y-2"
          >
            <h2>{{ cell.group ?? t('huvela.compensation.equity.overall') }}</h2>
            <UBadge
              v-if="cell.state === 'suppressed'"
              color="neutral"
              :label="t('huvela.compensation.equity.suppressed')"
            />
            <p v-else>
              {{ t('huvela.compensation.equity.gaps', { mean: cell.meanGap, median: cell.medianGap }) }}
            </p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
