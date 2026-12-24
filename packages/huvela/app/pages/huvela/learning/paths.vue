<script setup lang="ts">
import { PathsScreen } from '../../../areas/learning';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.nav.paths' }],
  permission: 'huvela.learning.view',
});
</script>

<template>
  <ImansPage
    id="huvela-learning-paths"
    width="full"
  >
    <PathsScreen />
  </ImansPage>
</template>
