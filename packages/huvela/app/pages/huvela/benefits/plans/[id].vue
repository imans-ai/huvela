<script setup lang="ts">
/**
 * One benefit plan with its versions, eligibility and cost lines (`/huvela/benefits/plans/[id]`).
 * Not available yet: the page says so.
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.benefits.nav.overview', to: '/huvela/benefits' }, { labelKey: 'huvela.benefits.breadcrumbs.plan' }],
  permission: 'huvela.benefits.view',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-benefits-plans-id"
    width="full"
  >
    <ImansEmptyState
      icon="i-lucide-gift"
      :heading-level="2"
      :title="t('huvela.benefits.placeholder.title')"
      :description="t('huvela.benefits.placeholder.description')"
    />
  </ImansPage>
</template>
