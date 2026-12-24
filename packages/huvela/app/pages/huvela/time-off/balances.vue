<script setup lang="ts">
/**
 * Lots and ledger per person, adjustments, policy assignment (`/huvela/time-off/balances`). Not
 * available yet: the page says so.
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.time_off.nav.time_off', to: '/huvela/time-off' }, { labelKey: 'huvela.time_off.nav.balances' }],
  permission: 'huvela.time_off.view',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-time-off-balances"
    width="full"
  >
    <ImansEmptyState
      icon="i-lucide-scale"
      :heading-level="2"
      :title="t('huvela.time_off.placeholder.title')"
      :description="t('huvela.time_off.placeholder.description')"
    />
  </ImansPage>
</template>
