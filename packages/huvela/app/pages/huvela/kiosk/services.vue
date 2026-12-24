<script setup lang="ts">
import { KioskServices } from '../../../areas/services';

// The Host device-page route is still pending (ADR 0173). The operations refuse Host Users.
definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.services.kiosk.title' }],
  permission: 'huvela.devices.manage',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-kiosk-services"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-tablet-smartphone"
        :title="t('huvela.services.kiosk.title')"
        :description="t('huvela.services.kiosk.description')"
      />
    </template>
    <KioskServices />
  </ImansPage>
</template>
