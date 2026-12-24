<script setup lang="ts">
/**
 * The Read Confirmation at an enrolled kiosk (`/huvela/kiosk/confirmations`; ADR 0173): a worker
 * without a sign-in confirms, with their PIN, an announcement addressed to them. Its commands admit
 * only the principal of a kiosk enrolled for `intranet.read_confirmation`; until the Host serves a
 * page to a browser holding only a device credential (the device page route, a Host request), the
 * page's Permission is the one that enrols kiosks, and a Host User is refused at the first step.
 */
import { KioskConfirmations } from '../../../areas/intranet';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.screens.kiosk.title' }],
  permission: 'huvela.devices.manage',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-kiosk-confirmations"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-tablet-smartphone"
        :title="t('huvela.intranet.screens.kiosk.title')"
        :description="t('huvela.intranet.screens.kiosk.description')"
      />
    </template>
    <KioskConfirmations />
  </ImansPage>
</template>
