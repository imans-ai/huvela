<script setup lang="ts">
/**
 * Pay Information Requests (`/huvela/compensation/equity/information-requests`). Not available yet:
 * the page says so.
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.equity', to: '/huvela/compensation/equity' }, { labelKey: 'huvela.compensation.breadcrumbs.information_requests' }],
  permission: 'huvela.pay_equity.run',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-compensation-information-requests"
    width="full"
  >
    <ImansEmptyState
      icon="i-lucide-mail-question"
      :heading-level="2"
      :title="t('huvela.compensation.placeholder.title')"
      :description="t('huvela.compensation.placeholder.description')"
    />
  </ImansPage>
</template>
