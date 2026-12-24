<script setup lang="ts">
/**
 * The competency library (`/huvela/competencies`): every competency with its group, kind, scale and
 * version; create one with `huvela.competencies.manage`. The body is the area's `LibraryScreen`.
 */
import { LibraryScreen } from '../../../areas/competencies';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.competencies.nav.competencies' }, { labelKey: 'huvela.competencies.nav.library' }],
  permission: 'huvela.competencies.view',
});
</script>

<template>
  <ImansPage
    id="huvela-competencies"
    width="full"
  >
    <LibraryScreen />
  </ImansPage>
</template>
