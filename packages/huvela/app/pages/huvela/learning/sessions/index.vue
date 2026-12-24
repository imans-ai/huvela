<script setup lang="ts">
import { SessionList } from '../../../../areas/learning';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.nav.sessions' }],
  permission: 'huvela.learning.view',
});
</script>

<template>
  <ImansPage
    id="huvela-learning-sessions"
    width="full"
  >
    <SessionList />
  </ImansPage>
</template>
