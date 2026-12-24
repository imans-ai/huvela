<script setup lang="ts">
import { SessionRoster } from '../../../../areas/learning';

definePageMeta({ layout: 'shell', section: 'me', permission: 'huvela.learning.teach',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.my_teaching', to: '/huvela/me/teaching' }, { labelKey: 'huvela.learning.breadcrumbs.session' }],
});
const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-me-teaching-session"
    width="full"
  >
    <SessionRoster
      :id="String(route.params.sessionId)"
      teaching
    />
  </ImansPage>
</template>
