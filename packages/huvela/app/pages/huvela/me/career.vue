<script setup lang="ts">
import { MyCareer } from '../../../areas/career';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.career.nav.my_career' }],
  permission: 'huvela.self.use',
});
</script>

<template>
  <ImansPage
    id="huvela-me-career"
    width="medium"
  >
    <MyCareer />
  </ImansPage>
</template>
