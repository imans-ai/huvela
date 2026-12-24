<script setup lang="ts">
import { LearningRequestForm, MyLearningList } from '../../../areas/learning';
/**
 * Compliance by report with unknown and overdue apart, who holds a Certification today,
 * assignments, requests and releases to decide (`/huvela/team/learning`).
 */
definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.learning.nav.team_learning' }],
  permission: 'huvela.learning.team',
});
</script>

<template>
  <ImansPage
    id="huvela-team-learning"
    width="full"
  >
    <MyLearningList lens="team-learning" />
    <LearningRequestForm team />
  </ImansPage>
</template>
