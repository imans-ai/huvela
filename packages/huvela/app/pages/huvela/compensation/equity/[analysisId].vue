<script setup lang="ts">
/**
 * One analysis and its runs (`/huvela/compensation/equity/[analysisId]`). Not available yet: the
 * page says so.
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.equity', to: '/huvela/compensation/equity' }, { labelKey: 'huvela.compensation.breadcrumbs.analysis' }],
  permission: 'huvela.pay_equity.view',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-compensation-equity-analysis"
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
