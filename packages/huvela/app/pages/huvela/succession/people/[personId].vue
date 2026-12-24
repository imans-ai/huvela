<script setup lang="ts">
/**
 * The talent card: every succession record about one person, the released placement and what the
 * person shared with HR (`/huvela/succession/people/[personId]`).
 */
import { SuccessionDesk } from '../../../../areas/succession';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.succession.nav.overview', to: '/huvela/succession' }, { labelKey: 'huvela.succession.breadcrumbs.talent_card' }],
  permission: 'huvela.succession.read',
});
const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-succession-people-personId"
    width="full"
  >
    <SuccessionDesk
      view="person"
      :record-id="String(route.params.personId)"
    />
  </ImansPage>
</template>
