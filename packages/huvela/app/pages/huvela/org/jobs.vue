<script setup lang="ts">
/**
 * The Job catalogue (`/huvela/org/jobs`): the Jobs as of a date beside each Job's detail and
 * history, with the create and edit forms. The body is the `structure` group's `JobsScreen`; its
 * copy is in `org-structure.json`.
 */
import { JobsScreen } from '../../../areas/org';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.org.nav.structure' }, { labelKey: 'huvela.org.nav.jobs' }],
  permission: 'huvela.org.view',
});
</script>

<template>
  <ImansPage
    id="huvela-org-jobs"
    width="full"
  >
    <JobsScreen />
  </ImansPage>
</template>
