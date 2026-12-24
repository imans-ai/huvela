<script setup lang="ts">
/**
 * Proficiency Scales (`/huvela/competencies/scales`): each family with its versions and levels. The
 * body is `ScalesScreen`.
 */
import { ScalesScreen } from '../../../areas/competencies';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.competencies.nav.competencies' }, { labelKey: 'huvela.competencies.nav.scales' }],
  permission: 'huvela.competencies.view',
});
</script>

<template>
  <ImansPage
    id="huvela-competencies-scales"
    width="wide"
  >
    <ScalesScreen />
  </ImansPage>
</template>
