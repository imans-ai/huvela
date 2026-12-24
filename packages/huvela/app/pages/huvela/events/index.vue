<script setup lang="ts">
import { EventsCalendar } from '../../../areas/intranet';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.breadcrumbs.events' }],
  permission: 'huvela.intranet.view',
});
const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-events"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-calendar-days"
        :title="t('huvela.intranet.breadcrumbs.events')"
        description=""
      />
    </template>
    <EventsCalendar />
  </ImansPage>
</template>
