<script setup lang="ts">
/**
 * Grades, Job Grade Mappings with evidence, and Pay Plans (`/huvela/compensation/grades`). The body
 * is the `structures` group's `GradesScreen`.
 */
import { GradesScreen } from '../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.grades' }],
  permission: 'huvela.compensation.view',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-grades"
    width="full"
  >
    <GradesScreen />
  </ImansPage>
</template>
