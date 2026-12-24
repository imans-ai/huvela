<script setup lang="ts">
/**
 * For me › Listening (`/huvela/me/listening`): the open survey invitations, answered on the
 * questionnaire kernel's page.
 */
import { MyListeningScreen, MySharedResults } from '../../../../areas/climate';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.climate.nav.my_listening' }],
  permission: 'huvela.self.use',
});
</script>

<template>
  <ImansPage
    id="huvela-me-listening"
    width="medium"
  >
    <MyListeningScreen />
    <MySharedResults />
  </ImansPage>
</template>
