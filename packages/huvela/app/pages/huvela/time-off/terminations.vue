<script setup lang="ts">
/**
 * Time off › After terminations (`/huvela/time-off/terminations`): HR's worklist of what a
 * termination did to time off that no longer stands (the termination was cancelled or the
 * relationship reinstated), to restore through the normal checks or leave as it is, and of what it
 * could not change (an absence in a closed period), to handle from the absence. Cancelling a
 * termination restores nothing by itself.
 */
import { RestorationList } from '../../../areas/time-off';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.time_off.nav.time_off', to: '/huvela/time-off' }, { labelKey: 'huvela.time_off_changes.terminations.title' }],
  permission: 'huvela.time_off.manage',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-time-off-terminations"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-rotate-ccw"
        :title="t('huvela.time_off_changes.terminations.title')"
        :description="t('huvela.time_off_changes.terminations.intro')"
      />
    </template>
    <RestorationList />
  </ImansPage>
</template>
