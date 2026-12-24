<script setup lang="ts">
import { EventView } from '../../../areas/intranet';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.breadcrumbs.events', to: '/huvela/events' }, { labelKey: 'huvela.intranet.breadcrumbs.event' }],
  permission: 'huvela.intranet.view',
});
const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-event"
    width="medium"
  >
    <EventView
      :id="String(route.params.id)"
      :key="String(route.params.id)"
    />
  </ImansPage>
</template>
