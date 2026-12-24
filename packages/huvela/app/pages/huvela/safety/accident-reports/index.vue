<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.accident_reports' }],
  permission: 'huvela.safety.occurrences_manage',
});

const { t } = useI18n();
const reports = useHuvelaQuery<{ id: string; kind: string; state: string; dueOn: string; clinicalSection: string }[]>('/api/huvela/ui/safety/accident-reports', { isEmpty: rows => !rows.length });
</script>

<template>
  <ImansPage
    id="huvela-safety-accident-reports"
    width="full"
  >
    <UAlert :description="t('huvela.safety.accident_reports.disclaimer')" />
    <HuvelaRegion :query="reports">
      <template #default="{ data }">
        <ul class="grid gap-4">
          <li
            v-for="report in data"
            :key="report.id"
          >
            <UButton
              variant="ghost"
              :to="`/huvela/safety/accident-reports/${report.id}`"
              :label="`${t(`huvela.safety.accident_reports.${report.kind}`)} · ${t(`huvela.safety.accident_reports.${report.state}`)} · ${report.dueOn}`"
            />
            <p>{{ t(`huvela.safety.accident_reports.${report.clinicalSection}`) }}</p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
