<script setup lang="ts">
/**
 * My vacation (`/huvela/me/time-off/vacation`): what there is to take and by when, proposing dates
 * with the legal choices, the agreement to accept and the 13th-salary advance. Phone-first, no
 * tables. The For me time-off page shows the same panel as a section.
 */
import { MyVacationPanel } from '../../../../areas/time-off';

definePageMeta({
  layout: 'shell',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.me', to: '/huvela/me' },
    { labelKey: 'huvela.time_off.nav.my_time_off', to: '/huvela/me/time-off' },
    { labelKey: 'huvela.time_off_programming.me.breadcrumb' },
  ],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-me-time-off-vacation"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-tree-palm"
        :title="t('huvela.time_off_programming.me.title')"
        :description="t('huvela.time_off_programming.me.intro')"
      />
    </template>
    <MyVacationPanel />
  </ImansPage>
</template>
