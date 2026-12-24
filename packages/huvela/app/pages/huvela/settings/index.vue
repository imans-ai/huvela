<script setup lang="ts">
/**
 * Settings: the landing of the section where each kernel module puts its own Settings page.
 */
import { HuvelaSectionLanding } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings' }],
  permission: 'huvela.settings.view',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-settings"
    width="wide"
  >
    <HuvelaSectionLanding
      section="settings"
      :nothing-for-you="{ title: t('huvela.settings.nothing.title'), description: t('huvela.settings.nothing.description') }"
    />
  </ImansPage>
</template>
