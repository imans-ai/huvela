<script setup lang="ts">
/**
 * Settings › Devices (`/huvela/settings/devices`, ADR 0173): the shared Devices of each
 * Establishment (a kiosk, a Notice Screen) and the Worker PINs HR hands over in person.
 */
import { DevicesSection, WorkerPins } from '../../../kernel/devices';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.devices.nav.devices' }],
  permission: 'huvela.devices.manage',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-settings-devices"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-tablet-smartphone"
        :title="t('huvela.devices.nav.devices')"
        :description="t('huvela.devices.page.description')"
      />
    </template>
    <div class="flex flex-col gap-10">
      <DevicesSection />
      <WorkerPins />
    </div>
  </ImansPage>
</template>
