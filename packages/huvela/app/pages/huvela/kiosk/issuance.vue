<script setup lang="ts">
import { KioskReceipt } from '../../../areas/issuance';

// ADR 0173: the Host still needs to mount this screen for a device principal.
definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.issuance.kiosk.title' }],
  permission: 'huvela.devices.manage',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-kiosk-issuance"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-package-check"
        :title="t('huvela.issuance.kiosk.title')"
        :description="t('huvela.issuance.kiosk.description')"
      />
    </template>
    <KioskReceipt />
  </ImansPage>
</template>
