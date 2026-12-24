<script setup lang="ts">
/**
 * Job Families and family groups (`/huvela/org/job-families`): the Job Matrix, then the list of
 * families as its twin. The body is the `structure` group's `JobFamiliesScreen`; its copy is in
 * `org-structure.json`.
 */
import { JobFamiliesScreen } from '../../../areas/org';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.org.nav.structure' }, { labelKey: 'huvela.org.nav.job_families' }],
  permission: 'huvela.org.view',
});
</script>

<template>
  <ImansPage
    id="huvela-org-job-families"
    width="full"
  >
    <JobFamiliesScreen />
  </ImansPage>
</template>
