<script setup lang="ts">
import { MyAppointments } from '../../../areas/services';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.services.breadcrumbs.appointments' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-me-appointments"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-calendar"
        :title="t('huvela.services.appointments.title')"
        description=""
      />
    </template>
    <MyAppointments />
  </ImansPage>
</template>
