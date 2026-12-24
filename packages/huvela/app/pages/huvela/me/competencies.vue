<script setup lang="ts">
/**
 * For me › My competencies (`/huvela/me/competencies`): what my job expects against what was
 * assessed, with each level's source; my answer to a direct assessment; my Observations and my
 * Reference Person labels. Phone-first.
 */
import { MyCompetenciesScreen } from '../../../areas/competencies';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.competencies.nav.my_competencies' }],
  permission: 'huvela.self.use',
});
</script>

<template>
  <ImansPage
    id="huvela-me-competencies"
    width="medium"
  >
    <MyCompetenciesScreen />
  </ImansPage>
</template>
