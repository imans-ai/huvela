<script setup lang="ts">
import { HuvelaRegion, HuvelaTable, useHuvelaQuery } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.catalogue' }],
  permission: 'huvela.insights.view',
});

interface Definition {
  code: string;
  labelKey: string;
  formulaKey: string;
  version: number;
  changelogKey: string;
}

const { t } = useI18n();
const catalogue = useHuvelaQuery<{ metrics: readonly Definition[] }>('/api/huvela/ui/insights/catalogue');
const columns = computed(() => [
  { accessorKey: 'labelKey', header: t('huvela.insights.catalogue.metric') },
  { accessorKey: 'formulaKey', header: t('huvela.insights.catalogue.formula') },
  { accessorKey: 'changelogKey', header: t('huvela.insights.catalogue.changelog') },
]);
const detail = (metric: Definition) => `/huvela/insights/catalogue/${encodeURIComponent(metric.code)}`;
</script>

<template>
  <ImansPage
    id="huvela-insights-catalogue"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-book-open"
        :title="t('huvela.insights.nav.catalogue')"
        :description="t('huvela.insights.catalogue.intro')"
      />
    </template>
    <HuvelaRegion :query="catalogue">
      <template #default="{ data }">
        <HuvelaTable
          :data="data.metrics"
          :caption="t('huvela.insights.nav.catalogue')"
        >
          <template #table>
            <UTable
              :data="[...data.metrics]"
              :columns="columns"
              :caption="t('huvela.insights.nav.catalogue')"
            >
              <template #labelKey-cell="{ row }">
                <ULink :to="detail(row.original)">{{ t(row.original.labelKey) }}</ULink>
              </template>
              <template #formulaKey-cell="{ row }">
                {{ t(row.original.formulaKey) }}
              </template>
              <template #changelogKey-cell="{ row }">
                {{ t('huvela.insights.catalogue.version', { version: row.original.version }) }} · {{ t(row.original.changelogKey) }}
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <UButton
              color="neutral"
              variant="link"
              :to="detail(row)"
              :label="t(row.labelKey)"
            />
            <p>{{ t(row.formulaKey) }}</p>
            <p class="text-sm text-muted">
              {{ t('huvela.insights.catalogue.version', { version: row.version }) }} · {{ t(row.changelogKey) }}
            </p>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
