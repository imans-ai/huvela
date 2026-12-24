<script setup lang="ts">
/**
 * One Occupational Exam (`/huvela/health/exams/[id]`). Not available yet: the page says so.
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.occupational_health.nav.exams', to: '/huvela/health/exams' }, { labelKey: 'huvela.occupational_health.breadcrumbs.exam' }],
  permission: 'huvela.occupational_health.view',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-health-exams-id"
    width="full"
  >
    <ImansEmptyState
      icon="i-lucide-stethoscope"
      :heading-level="2"
      :title="t('huvela.occupational_health.placeholder.title')"
      :description="t('huvela.occupational_health.placeholder.description')"
    />
  </ImansPage>
</template>
