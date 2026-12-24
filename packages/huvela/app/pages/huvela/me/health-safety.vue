<script setup lang="ts">
import { MyHealth } from '../../../areas/occupational-health';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.safety.nav.my_health_safety' }],
  permission: 'huvela.self.use',
});
</script>

<template>
  <ImansPage
    id="huvela-me-health-safety"
    width="medium"
  >
    <MyHealth />
  </ImansPage>
</template>
