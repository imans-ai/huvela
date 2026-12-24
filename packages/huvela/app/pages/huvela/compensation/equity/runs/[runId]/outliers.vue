<script setup lang="ts">
/**
 * The protected-blind outlier list (`/huvela/compensation/equity/runs/[runId]/outliers`). Not
 * available yet: the page says so.
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.equity', to: '/huvela/compensation/equity' }, { labelKey: 'huvela.compensation.breadcrumbs.outliers' }],
  permission: 'huvela.pay_equity.outliers',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-compensation-equity-outliers"
    width="full"
  >
    <ImansEmptyState
      icon="i-lucide-scale"
      :heading-level="2"
      :title="t('huvela.compensation.placeholder.title')"
      :description="t('huvela.compensation.placeholder.description')"
    />
  </ImansPage>
</template>
