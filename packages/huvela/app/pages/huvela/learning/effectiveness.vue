<script setup lang="ts">
import { EffectivenessScreen } from '../../../areas/learning';
/**
 * Reaction surveys and follow-ups (`/huvela/learning/effectiveness`).
 */
definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.nav.effectiveness' }],
  permission: 'huvela.learning.view',
});
</script>

<template>
  <ImansPage
    id="huvela-learning-effectiveness"
    width="full"
  >
    <EffectivenessScreen />
  </ImansPage>
</template>
