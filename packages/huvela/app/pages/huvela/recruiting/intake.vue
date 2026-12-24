<script setup lang="ts">
import { IntakeReview } from '../../../areas/recruiting';
/**
 * The Intake review queue (`/huvela/recruiting/intake`).
 */
definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.worklist', to: '/huvela/recruiting' }, { labelKey: 'huvela.recruiting.nav.intake' }],
  permission: 'huvela.recruiting.manage',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-recruiting-intake"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-inbox"
        :title="t('huvela.recruiting.nav.intake')"
        description=""
      />
    </template>
    <IntakeReview />
  </ImansPage>
</template>
