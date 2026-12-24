<script setup lang="ts">
/**
 * Request the ending of a report's relationship (`/huvela/team/offboarding/new`). Not available
 * yet: the page says so.
 */
definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.journeys.nav.team_journeys', to: '/huvela/team/journeys' }, { labelKey: 'huvela.journeys.breadcrumbs.new_offboarding' }],
  permission: 'huvela.offboarding.request',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-team-offboarding-new"
    width="full"
  >
    <ImansEmptyState
      icon="i-lucide-route"
      :heading-level="2"
      :title="t('huvela.journeys.placeholder.title')"
      :description="t('huvela.journeys.placeholder.description')"
    />
  </ImansPage>
</template>
