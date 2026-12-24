<script setup lang="ts">
/**
 * Succession Reviews (`/huvela/succession/reviews`).
 */
import { SuccessionDesk } from '../../../areas/succession';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.succession.nav.overview', to: '/huvela/succession' }, { labelKey: 'huvela.succession.nav.reviews' }],
  permission: 'huvela.succession.read',
});
</script>

<template>
  <ImansPage
    id="huvela-succession-reviews"
    width="full"
  >
    <SuccessionDesk view="reviews" />
  </ImansPage>
</template>
