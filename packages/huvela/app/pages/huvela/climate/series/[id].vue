<script setup lang="ts">
/**
 * One Series (`/huvela/climate/series/[id]`). Not available yet: the page says so.
 */
definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.climate.nav.surveys', to: '/huvela/climate/surveys' }, { labelKey: 'huvela.climate.breadcrumbs.series' }],
  permission: 'huvela.climate.view',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-climate-series-id"
    width="full"
  >
    <ImansEmptyState
      icon="i-lucide-message-circle-heart"
      :heading-level="2"
      :title="t('huvela.climate.placeholder.title')"
      :description="t('huvela.climate.placeholder.description')"
    />
  </ImansPage>
</template>
