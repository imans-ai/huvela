<script setup lang="ts">
/**
 * Reorganizations and their previews (`/huvela/people/reorganizations`): plans that change the
 * structure and the people in it on one future date. The body is the Reorganizations group's
 * screen.
 */
import { ReorganizationsScreen } from '../../../areas/people';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.people.nav.reorganizations' }],
  permission: 'huvela.org.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-people-reorganizations"
    width="full"
  >
    <ReorganizationsScreen />
  </ImansPage>
</template>
