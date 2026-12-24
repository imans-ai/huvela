<script setup lang="ts">
import { ListeningSettingsSection } from '../../../areas/climate';
import { RecognitionSettingsSection } from '../../../areas/recognition';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.climate.nav.settings' }],
  // The Shell's permission metadata only supports a single capability.
  middleware: [() => {
    if (import.meta.server) return;
    const session = useImansSession();
    if (!session.can('huvela.climate.configure') && !session.can('huvela.recognition.configure')) return navigateTo('/403');
  }],
});

const { t } = useI18n();
const session = useImansSession();
const listening = computed(() => session.can('huvela.climate.configure'));
const recognition = computed(() => session.can('huvela.recognition.configure'));
</script>

<template>
  <ImansPage
    id="huvela-settings-engagement"
    width="full"
  >
    <UCard v-if="listening">
      <ListeningSettingsSection />
    </UCard>
    <UCard
      v-if="recognition"
      id="recognition"
    >
      <ImansSectionHeader :title="t('huvela.recognition.settings.title')" />
      <RecognitionSettingsSection />
      <UButton
        v-if="session.can('huvela.catalog.view')"
        to="/huvela/settings/catalogs/org.company_value"
        variant="outline"
        icon="i-lucide-heart-handshake"
        class="mt-4"
        :label="t('huvela.org.nav.company_values')"
      />
    </UCard>
  </ImansPage>
</template>
