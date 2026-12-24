<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.accident_reports', to: '/huvela/safety/accident-reports' }, { labelKey: 'huvela.safety.breadcrumbs.accident_report' }],
  permission: 'huvela.safety.occurrences_manage',
});

const { t } = useI18n();
const route = useRoute();
const report = useHuvelaQuery<{ id: string; kind: string; state: string; dueOn: string; clinicalSection: string; receipt: string | null }[]>('/api/huvela/ui/safety/accident-reports', {
  query: computed(() => ({ id: String(route.params.id) })),
  isEmpty: rows => !rows.length,
});
</script>

<template>
  <ImansPage
    id="huvela-safety-accident-reports-id"
    width="full"
  >
    <UAlert :description="t('huvela.safety.accident_reports.disclaimer')" />
    <HuvelaRegion :query="report">
      <template #default="{ data }">
        <div
          v-for="row in data"
          :key="row.id"
          class="grid gap-4"
        >
          <h2>{{ t(`huvela.safety.accident_reports.${row.kind}`) }}</h2>
          <p>{{ t(`huvela.safety.accident_reports.${row.state}`) }}</p>
          <p>{{ t('huvela.safety.accident_reports.deadline') }}: {{ row.dueOn }}</p>
          <p>{{ t(`huvela.safety.accident_reports.${row.clinicalSection}`) }}</p>
          <p v-if="row.receipt">
            {{ row.receipt }}
          </p>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
