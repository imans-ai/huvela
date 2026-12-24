<script setup lang="ts">
/**
 * Expected levels by scope (`/huvela/competencies/profiles`): the profile of each scope on a date and
 * the profile a Job resolves to. The body is `ProfilesScreen`.
 */
import { ProfilesScreen } from '../../../areas/competencies';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.competencies.nav.competencies' }, { labelKey: 'huvela.competencies.nav.profiles' }],
  permission: 'huvela.competencies.view',
});
</script>

<template>
  <ImansPage
    id="huvela-competencies-profiles"
    width="full"
  >
    <ProfilesScreen />
  </ImansPage>
</template>
