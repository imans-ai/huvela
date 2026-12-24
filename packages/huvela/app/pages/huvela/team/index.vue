<script setup lang="ts">
/**
 * My team (`/huvela/team`): who is where today. A
 * coverage strip of in, away and not yet started filters the cards; from `@3xl` the viewer sits in
 * the middle with the reports around, and on a phone the same cards are one column under the strip.
 * The team section's other rows stay in the navigation. A viewer linked to no Person, or who
 * manages nobody today, gets the explanatory state instead of an empty list.
 */
import { MyTeamScreen } from '../../../areas/people';

definePageMeta({
  layout: 'shell',
  section: 'team',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team' }],
  permission: 'huvela.team.use',
});
</script>

<template>
  <ImansPage
    id="huvela-team"
    width="wide"
  >
    <MyTeamScreen />
  </ImansPage>
</template>
