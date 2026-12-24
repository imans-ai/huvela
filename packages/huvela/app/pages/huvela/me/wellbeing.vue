<script setup lang="ts">
import { WellbeingForMe } from '../../../areas/wellbeing';

definePageMeta({
  layout: 'shell',
  section: 'me',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.wellbeing.nav.programmes' }],
  permission: 'huvela.wellbeing.view',
});
</script>

<template>
  <ImansPage
    id="huvela-me-wellbeing"
    width="medium"
  >
    <WellbeingForMe />
  </ImansPage>
</template>
