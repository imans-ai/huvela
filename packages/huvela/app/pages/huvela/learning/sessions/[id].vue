<script setup lang="ts">
import { SessionRoster } from '../../../../areas/learning';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.nav.sessions', to: '/huvela/learning/sessions' }, { labelKey: 'huvela.learning.breadcrumbs.session' }],
  permission: 'huvela.learning.view',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-learning-sessions-id"
    width="full"
  >
    <SessionRoster :id="String(route.params.id)" />
  </ImansPage>
</template>
