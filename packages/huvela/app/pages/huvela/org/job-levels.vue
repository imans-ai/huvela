<script setup lang="ts">
/**
 * Job Levels by Career Track (`/huvela/org/job-levels`). The body is the `structure` group's
 * `JobLevelsScreen`; its copy is in `org-structure.json`.
 */
import { JobLevelsScreen } from '../../../areas/org';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.org.nav.structure' }, { labelKey: 'huvela.org.nav.job_levels' }],
  permission: 'huvela.org.view',
});
</script>

<template>
  <ImansPage
    id="huvela-org-job-levels"
    width="full"
  >
    <JobLevelsScreen />
  </ImansPage>
</template>
