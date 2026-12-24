<script setup lang="ts">
import { DeskAppointments } from '../../../areas/services';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.services.nav.desk', to: '/huvela/services' }, { labelKey: 'huvela.services.breadcrumbs.desk_appointments' }],
  permission: 'huvela.services.handle',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-services-appointments"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-calendar"
        :title="t('huvela.services.appointments.calendar')"
        description=""
      />
    </template>
    <DeskAppointments />
  </ImansPage>
</template>
