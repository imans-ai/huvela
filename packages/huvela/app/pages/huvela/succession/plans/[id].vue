<script setup lang="ts">
/**
 * One Succession Plan with its bench (`/huvela/succession/plans/[id]`).
 */
import { SuccessionDesk } from '../../../../areas/succession';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.succession.nav.overview', to: '/huvela/succession' }, { labelKey: 'huvela.succession.nav.plans', to: '/huvela/succession/plans' }, { labelKey: 'huvela.succession.breadcrumbs.plan' }],
  permission: 'huvela.succession.read',
});
const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-succession-plans-id"
    width="full"
  >
    <SuccessionDesk
      view="plan"
      :record-id="String(route.params.id)"
    />
  </ImansPage>
</template>
