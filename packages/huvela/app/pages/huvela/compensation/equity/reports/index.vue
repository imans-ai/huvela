<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../../../kernel/screens';
/**
 * Equity Report Cycles (`/huvela/compensation/equity/reports`).
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.equity_reports' }],
  permission: 'huvela.pay_equity.run',
});

const { t } = useI18n();
const cycles = useHuvelaQuery<readonly { id: string; period: string; eligibility: { state: string } }[]>('/api/huvela/ui/compensation/equity/reports');
</script>

<template>
  <ImansPage
    id="huvela-compensation-equity-reports"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-file-chart-column"
        :title="t('huvela.compensation.nav.equity_reports')"
        :description="t('huvela.compensation.equity.reportingIntro')"
      />
    </template>
    <HuvelaRegion :query="cycles">
      <template #default="{ data }">
        <ul class="grid gap-3">
          <li
            v-for="item in data"
            :key="item.id"
            class="flex min-h-16 flex-wrap items-center gap-3"
          >
            <UButton
              :to="`/huvela/compensation/equity/reports/${item.id}`"
              :label="item.period"
              variant="outline"
            />
            <UBadge
              color="neutral"
              :label="t(`huvela.compensation.equity.eligibility.${item.eligibility.state}`)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
